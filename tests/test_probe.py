import json

import httpx
from typer.testing import CliRunner

from seek import cli
from seek.client import PoliteClient


def test_manifest_probe_uses_fresh_downloads_and_records_individual_failures(tmp_path, monkeypatch):
    manifest = tmp_path / "manifest.json"
    manifest.write_text(
        json.dumps(
            {
                "English": [{"url": "https://example.org/en.vtt"}],
                "Hindi": [{"url": "https://example.org/hi.vtt"}],
            }
        )
    )

    def response(request):
        if request.url.path == "/en.vtt":
            return httpx.Response(200, text="WEBVTT\n\n00:00.000 --> 00:30.000\nhello\n")
        return httpx.Response(404)

    monkeypatch.setattr(
        cli,
        "PoliteClient",
        lambda cache, **kwargs: PoliteClient(
            cache, **kwargs, transport=httpx.MockTransport(response)
        ),
    )
    result = CliRunner().invoke(
        cli.app,
        [
            "probe",
            "--manifest",
            str(manifest),
            "--n",
            "1",
            "--interval",
            "0",
            "--reports",
            str(tmp_path / "reports"),
        ],
    )
    assert result.exit_code == 0, result.output
    report = json.loads((tmp_path / "reports/probe-local.json").read_text())
    assert report["English"] == {"ok": 1}
    assert report["Hindi"] == {"http_404": 1}
    assert report["files"] == [
        {"lang": "English", "url": "https://example.org/en.vtt", "status": "ok"},
        {"lang": "Hindi", "url": "https://example.org/hi.vtt", "status": "http_404"},
    ]


def test_probe_rejects_an_undersized_sample_instead_of_reporting_success(tmp_path):
    manifest = tmp_path / "manifest.json"
    manifest.write_text(json.dumps({"English": [], "Hindi": []}))
    result = CliRunner().invoke(cli.app, ["probe", "--manifest", str(manifest), "--n", "1"])
    assert result.exit_code == 2
    assert "not enough distinct" in result.output
