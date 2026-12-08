# 065 — Whether a cited passage holds its sentence

**Status**: decided, 4 December 2026: the closest sentence is not set in bold. The method and the
rule were merged before the run they judge: the rule in #579 and the harness in #580, both on
3 December, and the run is dated the 4th.

## Context

Two guarantees hold by construction: no answer is written without retrieved passages (ADR 011), and
a marker links only a passage that was retrieved. Two more are measured per answer by
`eval:answers`: the answer contains the expected value somewhere (`grounded`), and a marker points
at the answering passage somewhere (`cites`). None of them says whether the sentence a marker sits
in is held by the passage it cites. Since 1.14.0 that sentence is available (`claimAt`), so it can
be checked.

A second question rides on the same data. The source panel highlights the whole cited passage,
several sentences long, and the reader finds the supporting line alone. A closest-sentence heuristic
(`closestSentence`: the words a sentence shares with the claim, each weighted by how rare it is in
the passage) could point at it. But a guess shown as part of a citation is the precise-looking error
the panel exists to prevent, so it ships only on evidence.

## Options

- **A language-model judge**, reading each claim beside its passage. Rejected for now: a call per
  claim, a second model's bias inside a measure of the first, and a guess grading a guarantee.
- **Figures held, and the closest sentence against the golden quote.** Cheap, deterministic, and
  reproducible from the committed fixtures. It checks only what a figure can check.

## Decision

`pnpm eval:answers --support` measures two things, at the shipped eight passages and with the
oracle, over three runs, and writes `eval/support.md`:

- **Support per claim.** A claim is the sentence a linked run of markers sits in. Its figures
  (`figuresIn`: digit runs, with a currency sign before them or a percent sign or ordinal suffix
  after) are **held** when each appears, edge-aware, in a passage the sentence cites; **missed**,
  with the figures not found; or **none to check**, when the claim has no figure.
- **The closest sentence's hit rate.** For each pair of a claim and a cited passage that holds the
  answer, `closestSentence` runs on the passage as the panel shows it. It is a **hit** when the
  sentence it picks overlaps the golden quote.

**What these do not measure:** a paraphrase; a conversion such as "two weeks" for "14 days", which
reads as a miss; and a claim with no figure. A held figure says the passage carries the number, not
that the sentence uses it correctly.

**The rule, committed before the paid run.** The panel sets the closest sentence in bold if, at
eight passages and pooled over the three runs:

- the closest sentence overlaps the golden quote in **at least 90%** of the pairs;
- and **no question's majority is a miss**, counted over that question's pairs.

Otherwise it is declined, and the rate and the misses are recorded here. The support rate is
reported, not gated: a missed figure is a finding about the model, read case by case.

## Result

`eval/support.md`, three runs over a corpus of 25 passages:

| setting    | claims | held | missed | none to check | closest sentence on the quote |
| ---------- | ------ | ---- | ------ | ------------- | ----------------------------- |
| 8 passages | 101    | 60   | 5      | 36            | 74 of 89 (83%)                |
| oracle     | 70     | 56   | 1      | 13            | 67 of 70 (96%)                |

**The closest sentence is not set in bold.** At eight passages it lands on the golden quote in 83%
of the pairs, under the rule's 90%, and on "What do I get back if you miss a target?" it misses 9
of 12.

**Every miss is a claim about something other than the answer, and the rule stands anyway.** Each
of the 15 misses at eight passages is a sentence citing the answering passage for another fact in
it: "Standard plans do not carry service credits", where the question's quote is "credits 5% of the
monthly fee". In 9 of them the sentence picked is the one that carries the claim; in the other 6
the claim joins two of the passage's sentences, and one of the two was picked. No claim that states
the answer missed, and the oracle's 3 misses are the same kind. So the yardstick failed, not the
pick: a pair was formed for every claim citing the answering passage, and the golden quote marks
only the answer. The rule was fixed before the run so that a reading like this one could not move
it. Measuring again needs a quote per claim, and a rule committed before that run
(`docs/backlog.md`).

**The six figures counted as missed are the extractor's misreading.** `figuresIn` read "04", "07"
and "16" out of the codes E04, E07 and M16, which the manual carries whole, and `heldBy`'s edges
rightly refuse a digit run inside a word, so those six verdicts show nothing either way. No other
figure missed. Claims with no figure are 36 of 101 at eight passages and 13 of 70 with the oracle:
not most, so the judge stays rejected.

↳ **Amended, 4 December 2026.** `figuresIn` now reads the whole word that holds a digit (E04, M16,
3.5k), the edges `bounded` reads in the passage. `eval/support.md` stays as it was run.

## Consequences

- Claims without a figure go unchecked. If that turns out to be most of them, a judge comes back as
  the option to weigh.
- A break the unwrap keeps inside a sentence, such as "which is the" before "18th of each month",
  splits it in two, and the closest sentence can be half of it. The report lists such misses; the
  parked rule for a line that continues with a digit is the fix if they matter. None of the run's
  misses is one.
- The panel keeps highlighting the whole cited passage, with the claim quoted above it.
- `closestSentence` stays in `lib/rag/highlight.ts`, called only by the harness: it is the
  instrument the next measurement needs, and what the panel would import if a later rule passes.
  Its mutants count in the published mutation score.

↳ **Superseded for the closest sentence, 7 December 2026,** by
[ADR 066](066-the-closest-sentence-judged-where-it-can-be.md): two yardsticks designed after this
run's misses, judged on a new run under their own rule.
