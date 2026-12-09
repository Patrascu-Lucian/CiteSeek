# Whether a cited passage holds its sentence

Run 2026-12-08 by `pnpm eval:answers --support`: the 24 value
questions in `ANSWER_SET`, 3 runs each, at the shipped 8 passages and with
the oracle, the answering passage alone. ADR 065 and ADR 066 say what each measure counts and
what it does not cover.

## The rule

Committed in ADR 066 before the run: the panel sets the closest sentence in bold if, at
8 passages and pooled over the runs, at least 90% of answer pairs are on the golden quote
with no question's majority of them a miss, and at least 90% of figure pairs hold a figure in
the pick.

**Ships.** Answer pairs on the quote: 73 of 73 (100%); no question's majority is a miss. Figure pairs with a figure in the pick: 68 of 69 (99%). Common-word picks among them: 0, listed below.

## Each setting

A claim is a sentence carrying a linked marker. Held: each figure in it is in a passage it
cites. Missed: one is not. None to check: it has no figure. Every claim on the quote is
ADR 065's yardstick; the next two are ADR 066's.

| Setting | Claims | Held | Missed | None to check | Every claim on the quote | Answer claims on the quote | A figure in the pick | Common-word picks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 passages | 102 | 62 | 0 | 40 | 74 of 93 (80%) | 73 of 73 (100%) | 68 of 69 (99%) | 0 answer, 0 figure |
| oracle | 68 | 54 | 0 | 14 | 62 of 68 (91%) | 62 of 62 (100%) | 51 of 54 (94%) | 0 answer, 0 figure |

## Per question

Over all runs: the claims, those with a figure missed, and ADR 066's two yardsticks.

### 8 passages

| Question | Claims | Missed | Answer claims on the quote | A figure in the pick |
| --- | --- | --- | --- | --- |
| How quickly does someone get back to me if everything is down? | 9 | 0 | 3 of 3 (100%) | 9 of 9 (100%) |
| How long do you keep whatever I attach to a ticket? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much warning do I need to give before it renews? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| What do I get back if you miss a target? | 12 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| The boiler died in January. How fast should someone come? | 6 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much notice do I give to move out? | 5 | 0 | 3 of 3 (100%) | none |
| How much do I have to hand over at the start? | 9 | 0 | 3 of 3 (100%) | none |
| What hours is the standard plan covered? | 2 | 0 | 2 of 2 (100%) | 2 of 2 (100%) |
| How much force does the press develop? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How loud is it at a metre? | 4 | 0 | 3 of 3 (100%) | 5 of 5 (100%) |
| Which oil grade goes in it? | 5 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How often does the oil need changing? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| What oil temperature is too hot? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| What torque do the die bolts take? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How thin can a die be reground before it is scrap? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How far apart can the pressure sensors read before it stops? | 3 | 0 | 3 of 3 (100%) | 2 of 3 (67%) |
| What humidity needs a desiccant in storage? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much can the rent go up by? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How long does the deposit take to be protected? | 3 | 0 | 6 of 6 (100%) | 6 of 6 (100%) |
| How fast is a non-emergency repair attended? | 2 | 0 | 2 of 2 (100%) | 2 of 2 (100%) |
| How long can a guest stay before I have to tell anyone? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much is the extra deposit for a pet? | 3 | 0 | 3 of 3 (100%) | none |
| How much notice do I give if I am leaving? | 6 | 0 | 3 of 3 (100%) | none |
| What is the cap on credits in a month? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |

### oracle

| Question | Claims | Missed | Answer claims on the quote | A figure in the pick |
| --- | --- | --- | --- | --- |
| How quickly does someone get back to me if everything is down? | 2 | 0 | 2 of 2 (100%) | 2 of 2 (100%) |
| How long do you keep whatever I attach to a ticket? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much warning do I need to give before it renews? | 0 | 0 | none | none |
| What do I get back if you miss a target? | 7 | 0 | 2 of 2 (100%) | 2 of 2 (100%) |
| The boiler died in January. How fast should someone come? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much notice do I give to move out? | 2 | 0 | 2 of 2 (100%) | none |
| How much do I have to hand over at the start? | 0 | 0 | none | none |
| What hours is the standard plan covered? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much force does the press develop? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How loud is it at a metre? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| Which oil grade goes in it? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How often does the oil need changing? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| What oil temperature is too hot? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| What torque do the die bolts take? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How thin can a die be reground before it is scrap? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How far apart can the pressure sensors read before it stops? | 3 | 0 | 3 of 3 (100%) | 0 of 3 (0%) |
| What humidity needs a desiccant in storage? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much can the rent go up by? | 2 | 0 | 2 of 2 (100%) | 2 of 2 (100%) |
| How long does the deposit take to be protected? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How fast is a non-emergency repair attended? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How long can a guest stay before I have to tell anyone? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |
| How much is the extra deposit for a pet? | 3 | 0 | 3 of 3 (100%) | none |
| How much notice do I give if I am leaving? | 4 | 0 | 3 of 3 (100%) | none |
| What is the cap on credits in a month? | 3 | 0 | 3 of 3 (100%) | 3 of 3 (100%) |

## Every miss, and every common-word pick

### 8 passages

- **No figure in the pick** in run 1 of "How far apart can the pressure sensors read before it stops?": "The press stops when the two pressure sensors differ by more than 5 bar." picked "E07 indicates a pressure sensor disagreement: the two sensors differ by more than"

### oracle

- **No figure in the pick** in run 1 of "How far apart can the pressure sensors read before it stops?": "The press stops if the two sensors differ by more than 5 bar." picked "E07 indicates a pressure sensor disagreement: the two sensors differ by more than"
- **No figure in the pick** in run 2 of "How far apart can the pressure sensors read before it stops?": "The press stops when the two pressure sensors differ by more than 5 bar." picked "E07 indicates a pressure sensor disagreement: the two sensors differ by more than"
- **No figure in the pick** in run 3 of "How far apart can the pressure sensors read before it stops?": "The press stops if the two pressure sensors differ by more than 5 bar." picked "E07 indicates a pressure sensor disagreement: the two sensors differ by more than"
