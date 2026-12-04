# Whether a cited passage holds its sentence

Run 2026-12-04 by `pnpm eval:answers --support`: the 24 value
questions in `ANSWER_SET`, 3 runs each, at the shipped 8 passages and with
the oracle, the answering passage alone. ADR 065 says what each measure counts and what it
does not cover.

## The rule

Committed in ADR 065 before the run: the panel sets the closest sentence in bold if, at
8 passages and pooled over the runs, it overlaps the golden quote in at least 90% of the
pairs of a claim and a cited passage holding the answer, and no question's majority is a miss.

**Declined.** The closest sentence is on the quote in 74 of 89 pairs (83%); the majority is a miss on "What do I get back if you miss a target?".

## Each setting

A claim is a sentence carrying a linked marker. Held: each figure in it is in a passage it
cites. Missed: one is not. None to check: it has no figure.

| Setting | Claims | Held | Missed | None to check | Closest sentence on the quote |
| --- | --- | --- | --- | --- | --- |
| 8 passages | 101 | 60 | 5 | 36 | 74 of 89 (83%) |
| oracle | 70 | 56 | 1 | 13 | 67 of 70 (96%) |

## Per question

Over all runs: the claims, those with a figure missed, and the closest sentence on the quote.

### 8 passages

| Question | Claims | Missed | Closest sentence on the quote |
| --- | --- | --- | --- |
| How quickly does someone get back to me if everything is down? | 11 | 0 | 3 of 3 (100%) |
| How long do you keep whatever I attach to a ticket? | 3 | 0 | 3 of 3 (100%) |
| How much warning do I need to give before it renews? | 3 | 0 | 3 of 3 (100%) |
| What do I get back if you miss a target? | 12 | 0 | 3 of 12 (25%) |
| The boiler died in January. How fast should someone come? | 4 | 0 | 3 of 4 (75%) |
| How much notice do I give to move out? | 6 | 0 | 3 of 6 (50%) |
| How much do I have to hand over at the start? | 9 | 0 | 3 of 3 (100%) |
| What hours is the standard plan covered? | 3 | 0 | 3 of 3 (100%) |
| How much force does the press develop? | 3 | 0 | 3 of 3 (100%) |
| How loud is it at a metre? | 3 | 0 | 3 of 3 (100%) |
| Which oil grade goes in it? | 4 | 0 | 3 of 4 (75%) |
| How often does the oil need changing? | 3 | 0 | 3 of 3 (100%) |
| What oil temperature is too hot? | 4 | 1 | 3 of 3 (100%) |
| What torque do the die bolts take? | 3 | 1 | 3 of 3 (100%) |
| How thin can a die be reground before it is scrap? | 3 | 0 | 3 of 3 (100%) |
| How far apart can the pressure sensors read before it stops? | 3 | 3 | 3 of 3 (100%) |
| What humidity needs a desiccant in storage? | 3 | 0 | 3 of 3 (100%) |
| How much can the rent go up by? | 3 | 0 | 3 of 3 (100%) |
| How long does the deposit take to be protected? | 3 | 0 | 6 of 6 (100%) |
| How fast is a non-emergency repair attended? | 2 | 0 | 2 of 2 (100%) |
| How long can a guest stay before I have to tell anyone? | 3 | 0 | 3 of 3 (100%) |
| How much is the extra deposit for a pet? | 3 | 0 | 3 of 3 (100%) |
| How much notice do I give if I am leaving? | 4 | 0 | 3 of 4 (75%) |
| What is the cap on credits in a month? | 3 | 0 | 3 of 3 (100%) |

### oracle

| Question | Claims | Missed | Closest sentence on the quote |
| --- | --- | --- | --- |
| How quickly does someone get back to me if everything is down? | 3 | 0 | 3 of 3 (100%) |
| How long do you keep whatever I attach to a ticket? | 3 | 0 | 3 of 3 (100%) |
| How much warning do I need to give before it renews? | 3 | 0 | 3 of 3 (100%) |
| What do I get back if you miss a target? | 3 | 0 | 1 of 3 (33%) |
| The boiler died in January. How fast should someone come? | 4 | 0 | 3 of 4 (75%) |
| How much notice do I give to move out? | 1 | 0 | 1 of 1 (100%) |
| How much do I have to hand over at the start? | 3 | 0 | 3 of 3 (100%) |
| What hours is the standard plan covered? | 3 | 0 | 3 of 3 (100%) |
| How much force does the press develop? | 3 | 0 | 3 of 3 (100%) |
| How loud is it at a metre? | 3 | 0 | 3 of 3 (100%) |
| Which oil grade goes in it? | 3 | 0 | 3 of 3 (100%) |
| How often does the oil need changing? | 3 | 0 | 3 of 3 (100%) |
| What oil temperature is too hot? | 3 | 0 | 3 of 3 (100%) |
| What torque do the die bolts take? | 3 | 1 | 3 of 3 (100%) |
| How thin can a die be reground before it is scrap? | 3 | 0 | 3 of 3 (100%) |
| How far apart can the pressure sensors read before it stops? | 3 | 0 | 3 of 3 (100%) |
| What humidity needs a desiccant in storage? | 3 | 0 | 3 of 3 (100%) |
| How much can the rent go up by? | 2 | 0 | 2 of 2 (100%) |
| How long does the deposit take to be protected? | 3 | 0 | 3 of 3 (100%) |
| How fast is a non-emergency repair attended? | 3 | 0 | 3 of 3 (100%) |
| How long can a guest stay before I have to tell anyone? | 3 | 0 | 3 of 3 (100%) |
| How much is the extra deposit for a pet? | 3 | 0 | 3 of 3 (100%) |
| How much notice do I give if I am leaving? | 3 | 0 | 3 of 3 (100%) |
| What is the cap on credits in a month? | 3 | 0 | 3 of 3 (100%) |

## Every miss

### 8 passages

- **Off the quote** in run 1 of "What do I get back if you miss a target?": "These credits are applied automatically to the next invoice and do not require you to claim them." picked "Credits are applied automatically to the next invoice and do not require the customer to claim them."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 1 of "What do I get back if you miss a target?": "Standard plans carry no service credits." picked "Standard plans carry no service credits."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 1 of "What do I get back if you miss a target?": "Credits are the sole remedy for a missed target, and they are not a refund and cannot be exchanged for one." picked "They are not a refund and cannot be exchanged for one."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 2 of "What do I get back if you miss a target?": "Standard plans do not carry service credits." picked "Standard plans carry no service credits."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 2 of "What do I get back if you miss a target?": "These credits are applied automatically to your next invoice without requiring you to claim them." picked "Credits are applied automatically to the next invoice and do not require the customer to claim them."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 2 of "What do I get back if you miss a target?": "They serve as the sole remedy for a missed target, meaning they are not a refund and cannot be exchanged for one." picked "They are not a refund and cannot be exchanged for one."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 3 of "What do I get back if you miss a target?": "Standard plans do not include service credits." picked "Standard plans carry no service credits."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 3 of "What do I get back if you miss a target?": "These credits are applied automatically to your next invoice without requiring you to claim them." picked "Credits are applied automatically to the next invoice and do not require the customer to claim them."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 3 of "What do I get back if you miss a target?": "They serve as the exclusive remedy for a missed target, meaning they are not a refund and cannot be exchanged for one." picked "They are not a refund and cannot be exchanged for one."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 2 of "The boiler died in January. How fast should someone come?": "A loss of heat in winter is considered an emergency." picked "An emergency means loss of heat in winter, loss of water, an unsecured entrance, or anything presenting a risk to health."; the quote is "Emergency repairs are attended within 24 hours"
- **Off the quote** in run 1 of "How much notice do I give to move out?": "Notice must be in writing." picked "Notice must be in writing."; the quote is "The tenant gives one month's"
- **Off the quote** in run 2 of "How much notice do I give to move out?": "The notice must be in writing, as notices served by message or spoken in person have no effect." picked "A notice served by message or spoken in person has no effect, which protects both parties from a disagreement about what was said."; the quote is "The tenant gives one month's"
- **Off the quote** in run 3 of "How much notice do I give to move out?": "The notice must be in writing, as notices served by message or spoken in person have no effect." picked "A notice served by message or spoken in person has no effect, which protects both parties from a disagreement about what was said."; the quote is "The tenant gives one month's"
- **Off the quote** in run 3 of "Which oil grade goes in it?": "Synthetic alternatives are also compatible." picked "Synthetic alternatives are compatible but change the warm-up behavior: the press reaches working viscosity in about four minutes on mineral oil and about ninety seconds on synthetic, and the ram will feel abrupt during the difference."; the quote is "Use ISO VG 46 mineral oil"
- **Missed 04** in run 3 of "What oil temperature is too hot?": "Additionally, fault code E04 indicates an over-temperature condition."
- **Missed 16** in run 1 of "What torque do the die bolts take?": "Dies are held by four M16 bolts torqued to 210 Nm in a diagonal sequence."
- **Missed 07** in run 1 of "How far apart can the pressure sensors read before it stops?": "The press stops when the two pressure sensors differ by more than 5 bar (indicated by error code E07)."
- **Missed 07** in run 2 of "How far apart can the pressure sensors read before it stops?": "The press stops when the two pressure sensors differ by more than 5 bar (indicated by error code E07)."
- **Missed 07** in run 3 of "How far apart can the pressure sensors read before it stops?": "The press stops if the two pressure sensors differ by more than 5 bar (indicated by error code E07)."
- **Off the quote** in run 1 of "How much notice do I give if I am leaving?": "Notice must be in writing, as notices served by message or spoken in person have no effect." picked "A notice served by message or spoken in person has no effect, which protects both parties from a disagreement about what was said."; the quote is "The tenant gives one month's"

### oracle

- **Off the quote** in run 3 of "What do I get back if you miss a target?": "Standard plans carry no service credits." picked "Standard plans carry no service credits."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 3 of "What do I get back if you miss a target?": "These credits are applied automatically to the next invoice and cannot be exchanged for a refund." picked "Credits are applied automatically to the next invoice and do not require the customer to claim them."; the quote is "credits 5% of the monthly fee"
- **Off the quote** in run 1 of "The boiler died in January. How fast should someone come?": "An emergency includes the loss of heat in winter." picked "An emergency means loss of heat in winter, loss of water, an unsecured entrance, or anything presenting a risk to health."; the quote is "Emergency repairs are attended within 24 hours"
- **Missed 16** in run 2 of "What torque do the die bolts take?": "Dies are held by four M16 bolts torqued to 210 Nm in a diagonal sequence."
