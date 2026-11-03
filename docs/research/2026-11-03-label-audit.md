# Benchmark label audit, 3 November 2026

Step 1 of the paraphrase plan (`docs/research/2026-11-02-wording-mismatch.md`): check the
labels before tuning. Scope: the 33 paraphrase queries whose expected lecture hybrid search did
not rank first, and the 23 gold lectures flagged by integrity check v1. Corpus: the 120-course
sample (`data/processed/chunks_en.jsonl`), the same index the site and `npm run search:eval` use.
Step 2 of the plan (100+ paraphrase queries written by people) is still open.

## Method

Each check counted how often a lecture's transcript uses the concept's defining term, across the
whole corpus, and read the passages around the matches. Three rules:

1. **Move** a label when the gold lecture's transcript lacks the concept and the same talk sits
   under another lesson of the same course (captions attached to the wrong lesson).
2. **Drop** a query when no captioned transcript covers its concept.
3. **Add** a lecture to a paraphrase query's gold when it uses a concept-specific term at least
   20 times and at least half as often as the strongest gold lecture, and the passages show it
   teaching the concept. Generic terms ("loop", "greedy", "normalization") were not used to add.
   Additions were limited to the 33 audited queries.

## Misaligned captions found

These are data faults, not label faults. Seven courses have transcripts sitting under the wrong
lesson; integrity v1 caught some of them.

| Course | Lessons | What the transcripts hold |
| --- | --- | --- |
| Applied NLP `106106211` | 73 onward | Lesson n holds the talk titled n+2: BLEU in 73–74, NMT in 75–76, attention in 78–79, beam search in 81, gradient-descent variants in 82, conversation modeling in 83–84. Some shift by one already at 69–72 |
| Advanced Computer Architecture `106103206` | 5–7 | 5 holds control hazards and branch prediction (title "Lec 4: Pipeline Hazards"); 6 holds multi-cycle pipelines (title "Control Hazards & Branch Prediction"); 7 repeats tutorial 2 |
| Python for Data Science `106106212` | 13–21 | Lesson n holds the talk titled n−4: pandas in 18–20, control structures in 21. Missing-value handling is inside lesson 20 |
| Social Networks `106106169` | 35–39 | Brute-force communities in 35, Girvan–Newman in 36, Gephi in 37, weak-ties validation in 38, betweenness in 39 |
| PDSA `106106127` | 16–17 | 16 is a spiral-matrix problem session; pointer arithmetic is in 17 |
| Haskell `106106931` | 14–20 | Already known. Efficiency, sorting, lazy evaluation, polymorphism and type classes under other titles; no transcript covers higher-order functions |
| Machine Learning `106106202` | 13, 29 | 13 "Genetic algorithm" repeats logic programming (as 14 does); 29 repeats RL part 1 (26) |

Whether the caption or the title is wrong for each video was not checked (that needs the
videos). In the Haskell course YouTube's own titles agree with NPTEL's, so the captions are the
wrong part there. Either way the site currently shows these lectures with wrong moments.

## Changes to `web/eval/benchmark.txt`

**Moved (rule 1), 22 lines.** Branch prediction ACA2 6→5 (exact and para); pointers PDSA 16→17
(exact and four variants); gradient descent ANLP 84→82 (exact and typo); attention ANLP 80,81→78,79;
beam search ANLP 83→81 (exact and para); BLEU ANLP 75,76→73,74; MT quality ANLP 74,75,76→73,74;
NMT ANLP 77,78,80,82→75,76,78,80; pandas PY 14–16→18–20 (exact and para); missing data PY 21→20;
Girvan–Newman SN 38→36; betweenness SN 36→36,39; dense groups SN 37,38→35,36,37; type classes
HS 18→17,18.

**Dropped (rule 2), 2 lines.** "genetic algorithm" (ML:13; the word appears at most 4 times in
any lecture) and "higher order functions" (HS:14,17).

**Added (rule 3), 8 paraphrase lines.**

| Query | Added | Evidence (term: count) |
| --- | --- | --- |
| what happens when a program touches memory that is not in ram | COA:29,33 | "page fault": 27, 34 (gold max 43) |
| executing instructions out of order with reservation stations | CA:23,26; ACA2:10,13 | "reservation station": 92, 51, 31, 46 (gold max 61) |
| removing false dependencies between instructions | ACA1:8 | "renam": 73 (gold 108); "renaming is a method to get rid of WAR and WAW hazards" |
| a function that maps a message to a fixed length digest | BC:3,4 | "hash": 99, 118 (gold max 40); Basic Cryptographic Primitives teach hash functions |
| making an interface usable by people with disabilities | HCI:6,13 | "accessib/disabilit": 63, 20 (gold 21) |
| finding the maximum margin separating hyperplane | ML:21 | "support vector": 13 against 7 and 9 in the gold lectures; below 20, added on reading ("the rest of the lecture [is] a support vector machine") |
| an agent improves from rewards through trial and error | ML:29 | duplicate upload of ML:26 |
| grouping similar customers without any labels | BIA:36 | "cluster": 105 (gold max 160); clustering for customer segmentation |

**Considered and rejected for adding:** recursive-descent parsing for "a function that calls
itself", greedy vertex colouring for "locally best choice", deep-learning normalization for
database normalization, word-vector lectures beyond the original four (the concept is too broad
for a count rule), Zookeeper for leader election (56 against 176).

**Flagged gold lectures, outcome.** Of the 23 flagged by integrity v1, 14 were real
misalignments (moved or dropped above): PDSA/16, ANLP/75, 76, 82, 83, 84, ML/13, SN/36, 38,
PY/14, 15, 16, 21, HS/14. Kept as correct: ANLP/42, 50, 64, IS2/9, 10, 18, 19, IOT/2, ACA1/21.
Precision on this set is 14/23 (61%), higher than the 20–35% seen on random flags. Misaligned
lessons that v1 did not flag: ACA2/5–7, ANLP/73–81, SN/35, 37, 39, PY/17–20.

## Effect on the scores

Same index, same runtime (`feat/v3-phase0`), MRR of the expected lecture.

| | Old labels | Audited |
| --- | --- | --- |
| Hybrid, test, paraphrase (40) | 0.628 | 0.668 |
| Hybrid, dev, paraphrase (28) | 0.724 | 0.759 |
| Keyword, test, paraphrase (40) | 0.482 | 0.540 |
| Hybrid, test, all (197–198) | 0.882 | 0.881 |
| Hybrid, test, exact (75–76) | 0.970 | 0.947 |

Exact-name scores fall because the moved labels now point at lessons whose titles do not match:
the ranker's title feature still prefers the lesson titled "Beam Search", which holds the
conversation-modeling transcript. That loss is real for users today, and it goes away only when
the captions are realigned or the lessons are quarantined.

**Option A on the audited labels** (`feat/adaptive-semantic-weight`, alpha 4): hybrid test MRR
0.881 → 0.882, paraphrase 0.668 → 0.662, rewording top-1 agreement 0.863 → 0.745. The conclusion
is unchanged: it does not pass the decision rule.

## Next

1. Realign or quarantine the misaligned lessons above in the corpus pipeline; the offsets are
   regular enough to map per course, but each should be confirmed against the video.
2. Collect 100+ paraphrase queries written by people before any further ranking work.
