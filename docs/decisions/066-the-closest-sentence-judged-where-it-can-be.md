# 066 — The closest sentence, judged where it can be judged

**Status**: proposed, 7 December 2026.

## Context

ADR 065's run declined the bold closest sentence: 74 of 89 pairs (83%) on the golden quote at eight
passages, under its 90% bar. Every one of the 15 misses was a claim about another fact in the
answering passage, with the sentence carrying that claim picked (9) or one of the two it joins (6).
The golden quote marks only the answer, and a pair was formed for every claim citing the answering
passage. That decision stands.

The yardsticks below were designed after reading those misses, so they are judged only on a new run,
with fresh replies, and this rule merges before that run.

The panel would bold a sentence for every claim, not only the one that states the answer, so a rule
that judges the answer alone covers only part of what would ship.

## Options

- **A quote per claim in the golden set.** Exact, but every answer's other facts would need labels
  too, and I would be writing them after reading the misses they would judge.
- **The quote for claims that state the answer, and figures for the rest.** No new golden data:
  `grounds` decides whether a claim states the answer, and `figuresIn` and `heldBy` decide whether a
  pick carries the claim's numbers.

## Decision

`pnpm eval:answers --support` adds two yardsticks to ADR 065's, from the same replies, at the
shipped eight passages and with the oracle, over three runs:

- **On the quote, for claims that state the answer.** A pair is a claim whose text `grounds` the
  question's `answerContains`, with a cited passage that holds the answer. It is a hit when the
  sentence `closestSentence` picks, on the passage as the panel shows it, overlaps the golden quote.
- **A figure in the pick, for claims with figures.** A pair is a claim with any cited passage that
  carries at least one of its figures. It is a hit when the pick holds at least one of those
  figures.

**Misses.** A pick of nothing, when no word is shared or the best sentence is four-fifths of the
passage or more, is a miss in both. When a claim states the answer and another fact, and the pick
lands on the other fact's sentence, it is a miss on the quote: conservative, since the bold would
then point away from the answer.

**Common-word picks.** `closestSentence` weighs a shared word by `log(1 + N / df)`, which never
reaches zero, so a claim sharing only words such as "the" and "this" still gets a pick. A pick
whose every shared word is held by more than half of the passage's sentences is counted in both
yardsticks and listed. It is not gated: the picker stays as ADR 065 measured it, so the runs
compare. Every such pick among the gated pairs is read before the verdict, and what they show is
recorded here.

**What these do not measure:**

- a claim with neither the answer nor a figure: 36 of 101 claims had no figure in ADR 065's run, and
  fewer once the claims that state the answer in words are taken out;
- a claim that states the answer but cites no answering passage, which forms no answer pair and
  which `cites` already counts;
- a pick that holds the figure in a different sentence than the one the claim draws on, which counts
  as a hit;
- a pick on a passage cut mid-sentence by ADR 008's overlap, which can be half a sentence and still
  count.

**The rule, committed before the paid run.** The panel sets the closest sentence in bold if, at
eight passages and pooled over the runs, both hold:

- at least 90% of answer pairs are hits, and no question's majority of answer pairs is a miss;
- at least 90% of figure pairs are hits.

Otherwise it is declined, and the rates and the misses are recorded here.

## Consequences

- If it ships, the bold appears on claims of every kind while two kinds are measured, so the legend
  says it is a guess, not part of the citation.
- The pair logic moves from the harness into a pure module with tests, so a yardstick is a reviewed
  function rather than a reading of the report.
- The result and the decision are added here when the run is in.
