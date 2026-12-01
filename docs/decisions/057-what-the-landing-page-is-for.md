# 057 — What the landing page is for

## Context

The landing page is the only page a stranger reads before deciding whether anything else here is
worth their time. It had been written as a hero, three feature cards and a sign-in button: true
about the product, and indistinguishable from any other page making the same claims.

The product's entire argument is that an answer should be checkable. A page that asks to be taken on
trust argues against it.

Two facts shaped what the page could honestly do.

**There is no audience to convert yet.** `pnpm db:usage` against production on 18 September 2026
reports, for all time: 5 guest addresses, 126 guest requests, 2 signed-in accounts and 55 signed-in
requests. One account is mine. A guest is an `HMAC-SHA256` of an address, so those five are
five addresses rather than five people, and `pnpm demo:shots` runs against production, so some of
the guest requests are a screenshot refresh. Read honestly, the only reader is me. Nothing on
this page can be chosen by conversion data, because there is no conversion data.

↳ **Amended, 15 November 2026.** I am not the only reader anymore. On 13 November production held
five accounts that are not mine, four of them holding six documents between them, and one appeared
in the usage report's window. Guest traffic came from two addresses, consistent with me alone. And
"for all time" above was the last 30 days: the report reads usage rows, which are deleted after 30.
The decision stands, for a better reason: a handful of readers, counted in a window that forgets,
is no figure to put on a page.

**The numbers this project has are real and already committed.** `README.md` §Numbers and
`eval/report.md` hold latency measured from a European vantage point, a retrieval sweep, a refusal
harness and a mutation score — each the output of a command anyone can re-run.

## The options for proof

**Testimonials or logos.** There are none. Writing them would be fabricating evidence on the page
that claims answers cannot be fabricated. Rejected on the spot, and recorded here because it is the
default move and the reason it is wrong is the product's own thesis.

**Usage figures.** "N documents searched", "N questions answered". True numbers exist, and they
describe me using my own project. A count that implies an audience there isn't is a lie
told with real data.

**Measurements from committed runs.** Chosen. Every figure on the page is one a reader can find in a
file in this repository and reproduce with a documented command.

## Decision

The landing page has one job: **get a stranger to a cited answer without asking them for anything,
and make every claim on the way there checkable.**

That resolves the concrete questions as follows.

- **The demo is the primary action**, not sign-up. The filled button reaches the product; what it
  costs is a sentence underneath and the link's accessible description, not part of its label.
- **The page knows who is reading it.** A guest is not invited to start, and someone with an account
  is not offered a signup. This holds for the closing call to action as well as the hero.
- **Figures are quoted, not asserted.** `landing.test.tsx` looks each one up in `README.md` or
  `eval/report.md` and fails if it stops appearing there. A number typed on the page and nowhere
  else cannot ship. The mutation figure is checked against `eval/mutation.md` alone, which the run
  writes; the two latency figures still match README prose rather than a tool's output.
- **The screenshot is the product**, not an illustration — the source panel open beside a cited
  answer, in both palettes, written by `pnpm demo:shots`.
- **The README carries the method.** The strip gives the figure and links to the README's Numbers
  section, which states how each was taken and what it does not cover. Not `/about`, which holds no
  numbers on purpose — two copies of a measurement is one copy that goes stale.

And what the page deliberately does not claim:

- **No count of readers**, per the baseline above.
- **No "zero invented citations".** `eval/refusals.md` measures refusals that do carry a marker, so
  that number is not zero. The claim that survives is the structural one: an unresolvable marker
  renders as plain text, and the refusal is written by CiteSeek rather than by the model (ADR 055).
  Not "the model never runs on that branch": a follow-up is rewritten into a standalone query through
  one before the branch gives up (ADR 044). It never writes the reply, which is the claim that holds.
  Since ADR 058 a refusal in the declining form the prompt asks for links none of its markers, which
  narrows the gap without closing it: the model's rate is unchanged, and a refusal worded in a way the
  page does not recognize still links them.
- **Not "EU-only".** Data is stored in Frankfurt; document text still reaches Gemini.
- **Recall at three passages, not eight.** Recall reaches 1.00 at the eight passages the route
  actually retrieves, and precision there is 0.14 over three documents. Quoting the ceiling cell of
  a table whose neighbors are worse is selection, which is the same move as a testimonial with extra
  steps. The page says 0.95 at three.

## Consequences

- **The page is tuned by cold readers and measurement, not by analytics.** Cold reader #1 produced
  ADR 022. A second is owed against the rebuilt page. With five addresses all-time, a funnel would
  be noise presented as a finding.
- **A stale number fails a test rather than sitting on the page.** The cost is that re-running an
  evaluation can turn a unit test red, which is the intended direction: the page cannot drift away
  from the reports while the suite is green.
- **The screenshot costs a point at most, and does not move the LCP.** Locally the page measures 94
  with the figure and 94 to 95 without it, and the largest contentful paint is 3.0 s either way — so
  the figure _becomes_ the largest paint without making it later. CLS is 0 in both. Position and
  `priority` measure 94 as well. So did a narrower width, but on the mobile profile, which fetches
  the same image either way; on the desktop preset it is 100 before and after. It is recorded rather
  than tuned away, and owed a re-measure on the deploy, where the last landing run was 98.

  **Corrected on 30 September 2026.** This bullet first read "costs two Lighthouse points — 96 to
  94, LCP 2.7 s to 3.1 s", from a pair of runs taken on different builds on different days. Fifteen
  runs on one harness, back to back — nine with the figure, six without — do not reproduce it. The
  no-figure set ran first, so warming favored the with-figure set, and it still did not score
  higher; that bounds the cost rather than dismissing it. What the bullet should have said is that a
  single before-and-after pair is not a measurement of a difference.

- **`next/image` means sharp is invoked now**, which two comments in `pnpm-workspace.yaml` had said
  it never was — one of them the reason its version floor exists. What it decodes is two PNGs
  committed here, not anything a reader supplies.
- **What would reopen this:** real traffic, which would make conversion measurable and a funnel
  honest; a testimonial that is actually given; or a corpus where a quoted figure stops holding, in
  which case the test says so first.

## Amendment, 29 November 2026: the panel alone, at the size it was shot

The figure was the whole 1280×960 window drawn in a 35rem slot, at 44% of its size, so the claim it
illustrates was in text too small to read. From 1.14.1 it is two frames of the source panel alone,
written by `pnpm demo:shots` at 2×: 576×432 for a wide screen, drawn at 97% in the slot and at its
own size below `lg`, and 390×488 for a phone, at about 91%. A `<picture>` built with
`getImageProps()` switches between them at 640px, and each `<source>` declares its own size, so
neither aspect ratio moves the layout.

The panel is alone because at 1280px the answer's markers sit under it: no clip a reader can still
read holds both. What the marker claimed stays in the frame, since the panel quotes the answer's
sentence above the passage. So "the source panel open beside a cited answer" above describes the
figure before 1.14.1.

**Corrected on 1 December 2026.** Two statements above were wrong. "About 91%" came from a
screenshot taken in a desktop browser context, which kept a 10px scrollbar gutter that a phone does
not have: on a 390px-wide phone the frame is drawn at 366px, 94%. And the answer's markers do not
always sit under the panel; in 1.14.1's own README frame one sits just beside it. The panel is alone
because a clip that also took in the answer would be about 1,130px wide, drawn at under half its
size.

Measured on two local production builds served side by side, Lighthouse 12.8.2, five runs each,
interleaved, in the dark palette that headless Chrome takes from the machine:

| Landing, local, median   | Mobile, before | Mobile, after | Desktop, before | Desktop, after |
| ------------------------ | -------------- | ------------- | --------------- | -------------- |
| Performance              | 94 (61–94)     | 94 (73–94)    | 100             | 100            |
| Largest contentful paint | 3.08 s         | 3.07 s        | 0.67 s          | 0.66 s         |
| Total blocking time      | 49 ms          | 45 ms         | 0 ms            | 0 ms           |
| Cumulative layout shift  | 0              | 0             | 0               | 0              |
| The figure's image       | 46.2 KiB       | 63.0 KiB      | 34.9 KiB        | 41.7 KiB       |
| Page weight              | 344.7 KiB      | 355.8 KiB     | 333.5 KiB       | 334.4 KiB      |

- **Only bytes move.** The largest paint is the hero's heading in all twenty runs, so neither frame
  is on the critical path; I had expected the phone frame to become the phone's largest paint, and
  it does not. At the same width it weighs 16.9 KiB more than the window it replaces, a taller
  picture of denser text, and the page stops loading next/image's client component, a 6.1 KiB
  script, now that it renders a plain `<img>`. That leaves it 11.1 KiB heavier on a phone and
  1.0 KiB on a desktop.
- **Two mobile runs measured CLS 0.44, one on each side**, and the two low scores in the ranges are
  those runs. Both name the footer, which `app/(marketing)/loading.tsx` lets paint inside a phone's
  viewport before the page streams in. It predates this change, so it is in the backlog rather than
  here.

  **Corrected on 29 November 2026,** before the tag. The skeleton is in every response, with the
  page in a hidden block that React swaps in, so the footer jumps whenever the browser paints before
  the swap: at any session speed, and on desktop sizes too, as the release review measured. 1.14.1
  makes the skeleton a screen tall, which keeps the footer off the first screen (backlog).
