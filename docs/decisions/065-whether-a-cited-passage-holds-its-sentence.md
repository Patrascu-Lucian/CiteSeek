# 065 — Whether a cited passage holds its sentence

**Status**: proposed, 2 December 2026.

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

## Consequences

- Claims without a figure go unchecked. If that turns out to be most of them, a judge comes back as
  the option to weigh.
- A break the unwrap keeps inside a sentence, such as "which is the" before "18th of each month",
  splits it in two, and the closest sentence can be half of it. The report lists such misses; the
  parked rule for a line that continues with a digit is the fix if they matter.
- The result and the decision are added here when the run is in.
