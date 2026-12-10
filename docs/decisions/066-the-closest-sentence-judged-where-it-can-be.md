# 066 — The closest sentence, judged where it can be judged

**Status**: decided, 8 December 2026: the closest sentence is set in bold. The rule merged before
the run it judges (#593, 09:56 UTC), and the harness that applies it after the rule and before
the run (#594 and #597), all on 8 December.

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

↳ Since 1.16.1 `eval/support.md` counts the claims judged by neither yardstick, and the common-word
picks among every bold the panel would show. The flag misses a common word that is rare in its
passage: the E2E's fake reply is bolded on "this", which one sentence holds. So "judged by neither"
is the count that bounds the arbitrary bolds.

**The rule, committed before the paid run.** The panel sets the closest sentence in bold if, at
eight passages and pooled over the runs, both hold:

- at least 90% of answer pairs are hits, and no question's majority of answer pairs is a miss;
- at least 90% of figure pairs are hits.

Otherwise it is declined, and the rates and the misses are recorded here.

## Result

`eval/support.md`, three runs over a corpus of 25 passages, on `ai` 7.1.1 (#596), whose requests to
Gemini are byte-identical to 1.15.0's apart from the version it names:

| setting    | claims | answer claims   | figure in the pick | every claim (ADR 065) |
| ---------- | ------ | --------------- | ------------------ | --------------------- |
| 8 passages | 102    | 73 of 73 (100%) | 68 of 69 (99%)     | 74 of 93 (80%)        |
| oracle     | 68     | 62 of 62 (100%) | 51 of 54 (94%)     | 62 of 68 (91%)        |

**The closest sentence is set in bold.** Both conditions hold at eight passages: every answer pair
is on the golden quote, so no question's majority is a miss, and 68 of 69 figure pairs hold a
figure in the pick.

**The one miss at eight passages, and the oracle's three, are one sentence cut in half.** The press
manual's line "E07 indicates a pressure sensor disagreement: the two sensors differ by more than"
breaks before "5 bar", and the unwrap keeps a break before a line that starts with a digit. So the
segmenter ends the sentence there, and the pick holds it without its figure. It is the case ADR 065
named, a break the unwrap keeps inside a sentence; on the quote it still counts as a hit.

**No pick among the gated pairs rests on common words alone**, so the reading the rule asks for
found nothing to weigh.

**The same replies read 80% on ADR 065's yardstick**, against 83% on 4 December: the picker did not
change, and the yardstick made the difference. Every figure a claim states is in a passage it cites,
62 of 62 at eight passages, now that a code is read whole.

**What the two figures cover.** Both yardsticks judge claims that carry the answer's words or a
figure, usually the rarest words a claim shares with its passage, and rarity is what the picker
weighs. So the 100% and 99% say that a stated value finds its sentence. They say little about a
claim with neither, which is what the legend is for.

## Consequences

- The bold appears on claims of every kind while two kinds are measured, so the legend says it is a
  guess, not part of the citation. 1.16.0 put the legend where centering the bold scrolled it out of
  view; since 1.16.1 it stays in view.
- The pair logic moves from the harness into a pure module with tests, so a yardstick is a reviewed
  function rather than a reading of the report.
- A sentence a kept line break cuts in half is bolded only to the break, as the E07 sentence would
  be before "5 bar". The parked rule for a line that continues with a digit is the fix.

  ↳ Since 1.16.1 the picker reads across such a break, and the panel still shows it: see the
  amendment below.

## Amendment, 9 December 2026: the picker reads across a figure break

The release review of 1.16.0 put the one miss's cause in front of readers: the bold stopped where
the unwrap keeps a break before a line that opens with a digit, one line short of "5 bar" in the
press manual, and the demo handbook's hotel cap and payroll cut-off were bolded from the figure on,
without their subject.

`closestSentence` now segments a copy of the passage in which such a break reads as a space, one
character for one, so the panel's text and every offset stay as they were. A break joins only
after a line that ends mid-sentence, on a lowercase letter, a comma, a semicolon or a colon, and
has at least five words, and only before a figure that is not a list marker; a markdown heading
keeps its break too. Across the demo handbook and the three eval fixtures, it joins exactly three
breaks: E07, the hotel cap and the payroll cut-off.

I did not repeat the run. Re-picked offline on the passage the run cited, its four missed claims,
one at eight passages and three with the oracle, now pick the whole E07 sentence, "5 bar"
included. The other picks were not stored, so the Result above describes the picker as the run
measured it.
