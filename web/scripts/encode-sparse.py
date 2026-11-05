# /// script
# requires-python = ">=3.12"
# dependencies = ["torch", "transformers", "safetensors", "numpy", "huggingface_hub"]
# ///
"""Offline learned sparse expansion of search passages. Never runs at query time.

Usage, from web/:
  uv run --no-project scripts/encode-sparse.py golden   # tokenizer fixture for the TypeScript test
  uv run --no-project scripts/encode-sparse.py encode --input passage
  uv run --no-project scripts/encode-sparse.py encode --input titled

Input comes from `npm run sparse:prepare`. Output goes to
data/sparse-expansion/<revision>/<input>/ as
tokens.u16, weights.f32 and offsets.u32, in search index order.
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
from huggingface_hub import hf_hub_download
from transformers import AutoModelForMaskedLM, AutoTokenizer

MODEL = "opensearch-project/opensearch-neural-sparse-encoding-doc-v3-distill"
REVISION = "babf71f3c48695e2e53a978208e8aba48335e3c0"
ROOT = Path("../data/sparse-expansion")
# Padded tokens per batch. Output is tokens x 30,522 half-precision floats,
# so this bounds memory near 0.5 GB.
TOKEN_BUDGET = 8_000
HAND_CASES = [
    "C++",
    "don't",
    "naïve Bayes",
    "x86-64",
    "O(n log n)",
    "Dijkstra's algorithm!",
    "what's the time?",
    "hello\tworld\nagain",
    "a" * 120,
    "संगणक search",
    "pipeline 3.5",
    "",
]


def root_folder(path: Path) -> None:
    """A corpus gets its own root, because encoding overwrites what the root held."""
    global ROOT
    ROOT = path


def tokenizer():
    return AutoTokenizer.from_pretrained(MODEL, revision=REVISION)


def golden() -> None:
    """Writes expected pieces and the vocabulary they reach, so the test needs no download."""
    tok = tokenizer()
    lines = Path("eval/benchmark.txt").read_text().splitlines()
    queries = [line.split("|")[2] for line in lines if line and not line.startswith("#")]
    cases = sorted(set(queries + HAND_CASES))
    vocab = tok.get_vocab()
    reachable: dict[str, int] = {"[UNK]": vocab["[UNK]"]}
    expected = []
    normalizer, splitter = tok.backend_tokenizer.normalizer, tok.backend_tokenizer.pre_tokenizer
    for text in cases:
        expected.append({"text": text, "ids": tok(text, add_special_tokens=False)["input_ids"]})
        for word, _ in splitter.pre_tokenize_str(normalizer.normalize_str(text)):
            for start in range(len(word)):
                for end in range(start + 1, min(len(word), start + 60) + 1):
                    piece = word[start:end]
                    for form in (piece, "##" + piece):
                        if form in vocab:
                            reachable[form] = vocab[form]
    target = Path("tests/fixtures/wordpiece-golden.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(
            {"model": MODEL, "revision": REVISION, "vocab": reachable, "cases": expected},
            ensure_ascii=False,
            indent=0,
        )
        + "\n"
    )
    print(f"{len(cases)} cases, {len(reachable)} vocabulary entries, {target}")


def write_vocabulary(tok, folder: Path) -> None:
    """Vocabulary in id order and the model's IDF table aligned to it: all that query time needs."""
    size = tok.vocab_size
    words = [""] * size
    for token, index in tok.get_vocab().items():
        words[index] = token
    idf = json.loads(Path(hf_hub_download(MODEL, "idf.json", revision=REVISION)).read_text())
    values = [round(float(idf.get(word, 0)), 3) for word in words]
    (folder / "vocabulary.json").write_text(
        json.dumps(
            {"model": MODEL, "revision": REVISION, "vocabulary": words, "idf": values},
            ensure_ascii=False,
        )
    )
    print(f"vocabulary {size}, tokens with IDF {sum(1 for value in values if value > 0)}")


def encode(form: str) -> None:
    prepared = json.loads((ROOT / "input" / "inputs.json").read_text())
    folder = ROOT / REVISION / form
    done = folder / "encode.json"
    if done.exists() and json.loads(done.read_text())["fingerprint"] == prepared["fingerprint"]:
        print(f"{form}: already encoded")
        return
    folder.mkdir(parents=True, exist_ok=True)
    tok = tokenizer()
    if not (ROOT / REVISION / "vocabulary.json").exists():
        write_vocabulary(tok, ROOT / REVISION)
    texts = [json.loads(line)[form] for line in (ROOT / "input" / "inputs.jsonl").open()]
    if len(texts) != prepared["count"]:
        raise SystemExit("Input count does not match inputs.json")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = (
        AutoModelForMaskedLM.from_pretrained(
            MODEL,
            revision=REVISION,
            use_safetensors=True,
            dtype=torch.float16 if device == "cuda" else torch.float32,
        )
        .to(device)
        .eval()
    )
    special = torch.tensor(sorted(set(tok.all_special_ids)), device=device)

    full_lengths = np.array(
        [
            len(ids)
            for ids in tok(
                texts, add_special_tokens=True, truncation=False, return_attention_mask=False
            )["input_ids"]
        ]
    )
    truncated = int((full_lengths > 512).sum())
    order = np.argsort(-full_lengths, kind="stable")
    batches, current, longest = [], [], 0
    for index in order.tolist():
        length = int(min(full_lengths[index], 512))
        if current and max(longest, length) * (len(current) + 1) > TOKEN_BUDGET:
            batches.append(current)
            current, longest = [], 0
        current.append(index)
        longest = max(longest, length)
    if current:
        batches.append(current)

    results: list[tuple[np.ndarray, np.ndarray] | None] = [None] * len(texts)
    started = time.time()
    seen = 0
    with torch.inference_mode():
        for number, batch in enumerate(batches):
            feature = tok(
                [texts[i] for i in batch],
                padding=True,
                truncation=True,
                max_length=512,
                return_tensors="pt",
                return_token_type_ids=False,
            ).to(device)
            output = model(**feature)[0]
            values, _ = torch.max(output * feature["attention_mask"].unsqueeze(-1), dim=1)
            # The activation the v3 model card specifies.
            values = torch.log(1 + torch.log(1 + torch.relu(values.float())))
            values[:, special] = 0
            rows, columns = torch.nonzero(values, as_tuple=True)
            weights = values[rows, columns].cpu().numpy().astype(np.float32)
            rows, columns = rows.cpu().numpy(), columns.cpu().numpy().astype(np.uint16)
            for position, index in enumerate(batch):
                chosen = rows == position
                results[index] = (columns[chosen], weights[chosen])
            seen += len(batch)
            if number % 200 == 0:
                print(f"{form}: {seen}/{len(texts)} in {time.time() - started:.0f}s", flush=True)

    offsets = np.zeros(len(texts) + 1, dtype=np.uint32)
    for index, item in enumerate(results):
        offsets[index + 1] = offsets[index] + len(item[0])
    np.concatenate([item[0] for item in results]).astype("<u2").tofile(folder / "tokens.u16")
    np.concatenate([item[1] for item in results]).astype("<f4").tofile(folder / "weights.f32")
    offsets.astype("<u4").tofile(folder / "offsets.u32")
    seconds = time.time() - started
    summary = {
        "fingerprint": prepared["fingerprint"],
        "model": MODEL,
        "revision": REVISION,
        "input": form,
        "count": len(texts),
        "device": torch.cuda.get_device_name(0) if device == "cuda" else "cpu",
        "seconds": round(seconds, 1),
        "meanTokensPerPassage": round(float(offsets[-1]) / len(texts), 1),
        "truncatedOver512": truncated,
        "peakGpuBytes": int(torch.cuda.max_memory_allocated()) if device == "cuda" else 0,
    }
    done.write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["golden", "encode"])
    parser.add_argument("--input", choices=["passage", "titled"])
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    root_folder(args.root)
    if args.command == "golden":
        golden()
    else:
        if not args.input:
            raise SystemExit("--input is required")
        encode(args.input)


if __name__ == "__main__":
    main()
