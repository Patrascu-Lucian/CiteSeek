# Backlog

Parking lot for anything that isn't in the current milestone. No scope creep: ideas land
here, not in the current branch.

## Deferred from Milestone 0

- **Email magic-link sign-in.** Planned alongside GitHub OAuth.
  Deferred from Slice 3 because it needs an email-sending account (Resend or similar) that
  does not exist yet, and GitHub OAuth plus guest mode already satisfies the milestone's
  exit criteria. The Auth.js provider is a few lines once a sender is configured; the
  `verification_tokens` table it needs is already migrated.

  ↳ **Half-unblocked, 4 August 2026.** `citeseek.app` is bought, so the verified sending domain
  Resend requires is now available. The sender account itself is still the missing piece, and
  this stays parked until a contact form or magic-link actually needs one — a second auth path
  nobody has asked for is not worth the subprocessor entry on the privacy page.

  ↳ **Not Resend, 6 September 2026.** It fails the residency rule — see _"Resend fails the
  residency rule"_ below. The sender is Scaleway Transactional Email, and the account exists.

- **Google sign-in, if this is ever commercialized.** GitHub OAuth is a _developer_ credential:
  the right signal for a portfolio project read by engineers, the wrong one for a customer who has
  never made a GitHub account. Google is the highest-coverage consumer provider and costs no new
  subprocessor — it is already named on the privacy page for Gemini.

  **The provider config is not the work; account linking is.** Auth.js with a database adapter
  refuses by default when someone signs in with Google using an email already registered through
  GitHub — they get `OAuthAccountNotLinked`, which reads to a user as "your account is broken".
  Decide deliberately between linking automatically on a verified email (convenient, and only safe
  because both providers verify) and keeping the identities separate with an explanation. Whichever
  is chosen, the privacy page's "GitHub — only if you sign in with it" line has to change with it.

  Not needed for any milestone as scoped: the exit criterion is a stranger reaching a cited answer
  in two minutes, which they do as a guest with no sign-in at all.

  ↳ **Shipped 3 September 2026, and two claims above were wrong.**
  [ADR 051](decisions/051-linking-a-second-provider.md) took the third option this entry did not
  list: linking from a session the reader is already in, which needs no trust assumption at all.

  Linking automatically on a verified email is **not** "only safe because both providers verify" —
  `@auth/core`'s GitHub provider resolves the address as
  `(emails.find((e) => e.primary) ?? emails[0]).email` and never reads the `verified` flag its own
  type declares. That design would have rested on a guarantee nothing checks.

  And `OAuthAccountNotLinked` has not read as "your account is broken" since the error map shipped;
  it was already explained, just with no way through. It now names one.

- **Coverage thresholds in `vitest.config.ts`.** ~~The bar is ≥90% for `lib/rag` and
  `lib/ai`.~~ Done in Milestone 1 — both thresholds are enforced now that the directories
  have real content.
- ~~**HNSW index on `chunks.embedding`.**~~ Already done, and this entry was wrong: it was
  written before the dimension was settled and never updated once the schema landed. The
  index was created in migration 0000 (`chunks_embedding_idx`, `vector_cosine_ops`) at the
  same time as the table, because building it on an empty table is free — adding it later
  would mean a migration that rebuilds over every row.
- **Upgrade to TypeScript 7 / ESLint 10.** Blocked upstream — see
  `docs/decisions/001-pin-typescript-5-and-eslint-9.md`.

## Open decisions

- ~~**Generation provider — deliberately deferred to Milestone 2.**~~ Decided in Milestone 2:
  `gemini-3.5-flash-lite`, pinned, with `lib/ai/provider.ts` still the only file that names a
  provider. See `docs/decisions/012-generation-model.md`.

  The A/B this entry asked for has **not** happened and is now genuinely possible — it needed
  a working chat surface and real documents, neither of which existed when the entry was
  written. Worth doing once Milestone 2 ships: compare a larger Gemini model first (one
  identifier), then Groq or an OpenRouter free variant. The current choice is a starting
  point, not a verdict.

- **Keyword search alongside vector search (hybrid retrieval).** Planned for Milestone 2 as
  optional and not built. Embeddings match meaning, which is the point, but they are weakest on
  exactly the terms a reader is most likely to type verbatim: a product code, an error string, a
  person's name, an acronym that appears twice in a corpus. A lexical index (Postgres full-text
  search is already available) catches those, and the two are combined by rank rather than by
  score, since a cosine distance and a text-search rank are not on the same scale.

  Worth doing after the relevance floor is tuned, not before — the floor decides what counts as
  a match at all, and changing both at once would make neither measurable.

  ↳ **Built, measured, not shipped — ADR 021.** The harness is how it had to prove itself and it
  did not: lexical alone scores 0.53 MRR against the vector path's 0.82, and every fusion weight
  makes the blend _worse_ than vector alone. `gemini-embedding-001` already handles the
  term-heavy questions this was meant to rescue. The index and the two modules stay, unused by
  the product, so the question is one command to re-ask when the corpus is real.

  The floor gap ADR 020 opened is therefore still open. Hybrid was the candidate; what is left is
  a reranker over the top k, or accepting the floor as a filter and saying so — which the README
  now does.

- **The relevance floor short-circuits the `list_documents` tool.** The chat route refuses
  before calling the model when no passage clears `MAX_DISTANCE`. That is the right default —
  it is what makes "I don't know" structural rather than a prompt instruction — but it means a
  question _about_ the workspace rather than its contents ("what have I uploaded?") is refused
  instead of answered by the tool, because no passage will ever match it. The tool currently
  only fires on questions where retrieval already succeeded.

  Fixing it properly needs intent classification (is this a question about content, or about
  the collection?), which is a bigger change than it looks and was not in Milestone 2's scope.
  The cheap alternative — always calling the model and letting it decide — gives up the
  guarantee that an unanswerable question cannot produce a fabricated citation, which is the
  milestone's headline claim. Not obviously worth trading. Revisit once there is real usage
  showing whether anyone actually asks this.

- ~~**Per-session cap for guest mode.**~~ Decided in Milestone 3 — see
  `docs/decisions/014-usage-limiting.md`. One correction to the reasoning below: a _per-session_
  cap was never viable, because `/demo` mints a fresh session cookie on every visit, so the
  session is self-assigned. Guest limits count the client address instead. The original entry
  follows for the record.

  Not a quota-exhaustion worry — free-tier Flash-Lite
  allows roughly 1,000–1,500 requests/day, and a guest session of ~5 questions means
  200–300 sessions/day, far beyond what a portfolio demo sees organically. The real
  exposure is a bot or a single abusive visitor. So the guard is a per-session/IP cap plus
  a graceful "demo limit reached" state — _not_ keeping the demo switched off, which would
  break the cold-link scenario Milestone 5 depends on — a stranger opening the URL with no
  explanation. Folds
  into Milestone 3 rate limiting; may want a cheap guard as soon as guest mode is live.

- ~~**Verify the EEA data-protection exception against the real account.**~~ **Overtaken by
  ADR 025.** The account is EEA-billed, so the exception plausibly applied — but the paid tier was
  attached anyway rather than relying on it. A guarantee that follows a billing region is one
  address change away from lapsing, and a privacy page should not rest on something that can move
  without anyone noticing. Re-read this if billing ever leaves the EEA.

## Known defects

- ~~**`pnpm db:seed` cannot tell which database it reached.**~~ **Fixed.** `assertHostWasChosen`
  refuses any remote host that `SEED_HOST` has not named, and a mismatch reports both the host
  asked for and the one resolved. Read from the shell rather than `.env.local`, on the same
  provenance argument as the embedder guard beside it: the file that supplied the wrong answer
  cannot also be the one that confirms it.

  Worth keeping for the shape of it. The existing guard was the right _idea_ aimed at the wrong
  _subject_ — it checked which embedder and never which database — which is how the third
  occurrence walked past it (`docs/code-review-notes.md`).

- **A link clicked during hydration commits the URL and never renders the destination.**

  Diagnosed rather than guessed. Under load — `--repeat-each=40 --workers=4` against one Next
  process, on the wordmark's `/sign-in` → `/` transition — it fails about **3 times in 120
  runs**. Waiting for React to own the anchor first: **0 in 80**.

  What the failure looks like is what identifies it. The accessibility snapshot has the header
  and the footer, **no `<main>` at all** — so neither the page nor `(marketing)/loading.tsx` is
  on screen — and Next's route announcer is present but **empty**, which is its state until a
  navigation completes and announces a title. The URL has already changed. So the router began a
  transition, committed the URL, and never finished it.

  **Timeouts are not the answer**, which is the part worth keeping: raising the assertion to 15s
  and then to 30s changed the failure rate not at all. It waits the full thirty seconds. Whatever
  the router is waiting for never arrives rather than arriving late.

  The window is between paint and hydration, and it is the same window in which a click on the
  theme control is dropped — different symptom, one cause. A real reader can hit it, and it is
  the likely explanation for "a route change sometimes takes too long" locally, where a remote
  database in Frankfurt (measured: 34 ms per query, ~100 ms for a workspace render) lengthens
  every server render and with it the time before hydration finishes.

  ↳ **One of those queries is the session lookup, and it runs on every request.** Auth.js is on
  database sessions here (ADR 005), so a route that never reads the user still pays a round trip
  before it can render. That is a documented trade rather than an oversight — but it is a
  contributor to this window, and the two were tracked as unrelated until an outside review put
  them together. Anything that shortens the window has to count it.

  **Not ours to fix directly.** It reproduces on `main`, so it predates the recent header work,
  and the project is already on Next 16.2.12 — the latest release. What shortens the window is a
  smaller client bundle, which the README's own numbers show is where the workspace route's
  remaining weight is (124 KB of unused AI SDK and Zod).

  The E2E suite waits for hydration before clicking (`e2e/hydration.ts`) because it is testing
  the wordmark, not the handover. That is a workaround, and the underlying defect is this entry.
  Worth filing upstream with the reproduction above.

## Deployment

- **A provider's secrets have to exist before the release that ships its button**, which is an
  ordering the pipeline does not enforce. Google sign-in is on `develop` and reaches a reader only
  when `main` moves for v1.5.0; with `AUTH_GOOGLE_ID` unset in production that merge publishes a
  button nobody can use. The provider config resolves per request, so nothing fails at build time
  and nothing is red — the first evidence is a reader clicking it. Set the variables in Vercel
  first, then release.

- ~~**Nothing ties a schema change to a production migration.**~~ Closed in Milestone 3 — see
  `docs/decisions/015-schema-drift.md`. Neither of the two options recorded below was taken:
  migrating in the pipeline would let a _preview_ build mutate whichever database Preview points
  at, and failing at startup would take the whole site down rather than one route. A build-time
  **check** fails the deploy instead, leaving the running version serving. The original entry
  follows for the record.

  A migration added during
  development is applied locally and then shipped, and production only finds out when a
  query touches the missing column. This has already caused one production outage: migration
  0001 added `content_text` and `page_spans`, was applied to the dev branch only, and uploads
  returned a 500 with no body while the documents list kept working — because the list selects
  columns explicitly and the insert did not.

  Two candidate fixes, neither obviously right:

  - **Migrate in the deploy pipeline.** Reliable, but a migration running as a side effect of
    a build is hard to reason about when it half-fails, and it would run on every preview
    deployment too.
  - **Fail fast on schema drift.** A startup check comparing the migration journal against
    the database, so a mismatch is an immediate, explicit error rather than a 500 on the
    first request that happens to touch a new column.

  The second is more honest about what went wrong. Worth deciding before Milestone 2 adds
  more migrations.

## Only if it earns money

Deliberately not built yet — see `docs/decisions/007-commercial-optionality.md` for why
each of these is reversible and therefore safe to defer.

- **Vercel Pro ($20/mo).** Hobby is restricted to non-commercial personal use, so the first
  paying customer makes the current plan a terms of service violation. A billing page, not a migration.
- **Privacy policy, terms of service, sub-processor list, DPA.** Required before taking
  money from EU customers; easier to write once the product's real data flows exist.

  ↳ **Resolved in Milestone 4, against this entry.** The privacy page and terms shipped, and the
  filing above was wrong: the trigger is not revenue but **processing**, and the app accepts
  third-party uploads today. A DPA and a formal sub-processor list still belong here, because
  those are commitments a company makes; saying accurately what happens to a file is not.

- ~~**A paid or DPA-covered model provider.**~~ **Done, 6 August 2026 — ADR 025.** The original
  entry follows. The current Gemini free tier is for development
  and the seeded demo only. Before real users upload their own documents, the provider needs
  either a paid tier or a data processing agreement — processing someone else's personal
  data on a free consumer tier is not a position to defend, independently of whether that
  tier trains on the content.
- ~~**Cross-tenant leakage test in CI.**~~ Done in Milestone 1 — seven tests in
  `lib/documents/queries.integration.test.ts` prove another workspace's documents cannot be
  listed, found, updated, deleted, or have chunks read or written, and they run in CI
  against a real database.

## Ideas (unscheduled)

- ~~**A page-shell component for the gutter.**~~ **Done.** `pageShell(width, className)` in
  `components/ui/page-shell.ts` owns `mx-auto w-full px-3 py-12 sm:px-6` and the three widths;
  fourteen call sites pass only what differs. `py-12` is the default because eight of them want
  it, and `cn` lets the rest override it.

  **Not the component this entry asked for**, for the reason the entry missed: the gutter sits on
  four different elements — `main`, `section`, `footer`, `div`. A component would have needed an
  `as` prop, burying a semantic choice behind a string. A function returning classes keeps the
  element visible where it can be audited, and still removes the whole repetition rather than the
  quarter a static utility class would have.

  Two corrections to the entry: it was 14 files, not 18, and `error.tsx`/`not-found.tsx` never
  carried the gutter at all.

  **The first pass found only twelve**, and review caught the two it missed — the landing hero and
  the header nav, both written `mx-auto flex w-full max-w-…` with a class in the middle. The grep
  that "verified" the extraction searched for the literal `mx-auto w-full max-w-`, so it could not
  match them: the check was incapable of finding what it was claiming. Worse, one of the two sat
  thirty lines from a block the same commit had converted.

- **UUIDv7 primary keys instead of UUIDv4.** Postgres 18 ships a native `uuidv7()`.
  The schema currently uses Drizzle's `defaultRandom()`, which is `gen_random_uuid()`
  (v4, fully random), so every insert lands at a random point in the primary key's
  B-tree. v7 is time-ordered and gives sequential inserts — meaningful for `chunks`,
  where one PDF bulk-inserts several hundred rows. Deferred because it pins the schema
  to Postgres 18 specifically, and the gain is unmeasured at portfolio data volumes.
  Worth benchmarking during Milestone 1 ingestion work rather than assuming.

- Bundle-size budget enforced in CI for the chat route.
- Lighthouse CI as a PR gate rather than a manual measurement.

- ~~**One rule for confirming a destructive action.**~~ **Done**, 21 August 2026 —
  [ADR 042](decisions/042-one-rule-for-destroying-something.md). The rule is written down, the two
  false claims are deleted, and deleting an exchange joined the middle tier rather than earning a
  lighter one. **Undo was designed and rejected**: restoring after the fact needs an endpoint
  taking message content from the client, which is ADR 035's failure self-inflicted, and deferring
  the delete holds the cap shut at the moment a reader is deleting to make room. The frequency
  premise was also weak — 40 saved messages is 20 exchanges, not a daily habit. Revisit if the
  server ever holds deleted rows itself, which would make restore safe. The original entry follows.

  There are three now and they do not agree:
  deleting an account requires typing a word, deleting a conversation opens a dialog naming it,
  deleting a document happens on the first click. The graduation is defensible — account, then
  conversation, then a document that can be uploaded again — but it was arrived at one report at
  a time rather than decided. Worth settling as a single rule, with undo considered as the
  alternative to confirmation: a delete that can be taken back for a few seconds interrupts
  nobody and protects the same mistake.

  ↳ **"Deleting a document happens on the first click" is false**, found 21 August 2026 while
  sizing this for Milestone 8. `components/documents/document-list.tsx` opens an `AlertDialog`
  naming the file and exactly what goes with it — "the document, its extracted text and every
  passage indexed from it". A comment in `components/chat/conversation-list.tsx` repeats the same
  false claim and points here, so the two have been agreeing with each other rather than with the
  code.

  So this is **not three rules that disagree**. It is one rule already implemented twice — a dialog
  naming the object and its cost — plus one deliberate escalation for the account, and two written
  claims that outlived the code. The work is writing the rule down and deleting the two statements,
  not a retrofit.

  What is still genuinely open is the tier below: a per-turn delete is frequent and small, and the
  conversation dialog's own comment already makes the argument one level up — "a typed confirmation
  on every row trains the reader to type through it". A dialog on every turn trains the reader to
  click through it. That is the case for undo, and it is Milestone 8's to settle.

- **A PDF line that continues with a digit or a sign keeps its break.** Since 1.14.0 the source
  panel joins a line break only where the next line starts lowercase, because a list item starts
  with a dash or a digit and a continuation can look the same. The demo handbook keeps two such
  breaks mid-sentence: "…which is the" before "18th of each month", and "…capped at" before
  "£180 per night". Telling a continuation from a list item needs a rule, worth writing only if a
  reader trips over one.

  ↳ **8 December 2026: it now cuts a closest sentence too.** The press manual breaks the E07
  sentence before "5 bar", so ADR 066's run picked "…differ by more than" without its figure, the
  only figure miss at eight passages. A bold sentence would stop at the same break.

  ↳ **9 December 2026: the closest sentence reads across it.** `closestSentence` segments the
  passage with such a break read as a space when the line before ends mid-sentence, so the E07,
  hotel and payroll sentences are bold whole (ADR 066's amendment). The panel's text still breaks
  there, so the entry stays open for the display.

## Measured, for the bundle budget

- **Workspace page initial JS: 694 KB uncompressed** (11 chunks), measured against the
  production build by reading the script tags the page actually serves. The chat UI brought
  `streamdown` in for streaming-safe markdown, which pulls `mermaid` and a syntax
  highlighter transitively — but both sit behind `React.lazy`, and **neither appears in any
  chunk the page loads**, confirmed by grepping the served chunks. The 428 KB chunk holding
  them is only fetched if an answer contains a diagram or a code block, which document
  answers essentially never do.

  Recorded now so the Milestone 3 bundle budget has a baseline to compare against rather
  than a target invented after the fact.

- **A PDF as the demo document, for page-numbered citations.** The seeded fixture is
  Markdown, which has no pages — so demo citations show a filename but never "page 7", and
  the page number is one of the more convincing details of the citation UI. Page numbers are
  covered by tests (`chunking`, `normalize`, `pipeline`, `ingest` and `retrieve` suites all
  exercise them), so nothing is unverified; this is demo polish, not a gap.

  Blocked on authoring a PDF we can actually commit. A third-party sample PDF is not
  publishable on a public repo with no license file, and the fixture has to be committed or
  CI and fresh clones have nothing to seed. Folds naturally into Milestone 4's demo-content
  curation.

## Observed in production, for Milestone 3

- **Dark mode: the palette exists and nothing can reach it.** `app/globals.css` carries a
  complete `.dark` token block from the shadcn scaffold, and the Tailwind variant is
  **class-based** (`@custom-variant dark (&:is(.dark *))`). No provider, toggle or script ever
  adds that class, so the palette is dead code — and because the variant is class-based rather
  than media-query based, a visitor whose system is set to dark currently gets the light app.

  Deferred to **Milestone 4**, not to "someday", for three reasons that are all about cost
  elsewhere:

  - **A second theme doubles the accessibility surface.** Every axe scan has to run twice, and
    the hand-written checks — the citation chip against its bubble especially — have to hold in
    both. That contrast pair is exactly what shipped broken once.
  - **It must not land before the performance numbers.** Class-based theming under SSR needs a
    blocking inline script before first paint to avoid a flash, which is precisely the kind of
    thing Lighthouse measures. Introducing it mid-measurement means the numbers describe a
    moving target.
  - **The toggle needs a home.** Milestone 4 already adds an account page and a navigation menu;
    a theme control belongs in one of them rather than being bolted onto the header first and
    moved later.

- **Local E2E runs accumulate usage against one caller, and can exhaust the guest daily cap.**
  Every local guest hashes to the `"local"` address sentinel, so ~20 runs of the suite reach the
  40-request guest daily cap on the development database. `USAGE_LIMITS=off` in
  `playwright.config.ts` prevents enforcement — but only for a server Playwright _starts_.
  `reuseExistingServer` is true locally, so a stale `pnpm start` left on port 3000 by anything
  else is reused **with the flag absent**, and the whole suite then fails on
  `capacity_reached` with no obvious connection to the cause.

  Verified rather than guessed: with the flag set the chat route answers 200 against the same
  40 rows; without it, 429. Instrumenting the webServer command confirmed Playwright does pass
  the variable to servers it spawns.

  Two candidate fixes, neither done: give each run a distinct
  `x-vercel-forwarded-for` via Playwright's `use.extraHTTPHeaders`, so runs stop sharing a
  bucket and the real limits stay exercised; or have the suite fail loudly when the server it
  attached to lacks the flag, rather than failing 6 specs for an unrelated-looking reason. The
  second is the more general fix — a harness that silently attaches to a differently-configured
  server is a category of confusion, not one bug.

- **`/w` and `/demo` can give no navigation feedback at all.** Both are redirect-only route
  handlers, so a click leaves the browser sitting on the old page until the server answers.
  Neither mechanism reaches them: `loading.tsx` needs a React tree that does not exist for a
  route handler, and `useLinkStatus` does not report pending for a navigation that is not a
  client-side transition — measured, not assumed. Every _page_ route now has a loading boundary,
  so this is the only remaining gap.

  Left as is on the evidence: `/demo` measures **134 ms** in production (README, region
  colocation), which is below the threshold where an indicator helps — at that speed a loader
  flashes, which is worse than nothing. Revisit if cold starts make it perceptible.

  The tempting fix is converting them to pages so they can have boundaries, and it has a
  specific hazard: Next prefetches `<Link>` targets, and `/w` **creates a workspace**. A page
  that writes could have its write triggered by a hover. The route handler is the right home for
  it, as its own comment says.

- **Nothing consumes the signal that usage recording failed.** `recordUsage` returns
  `{ recorded: boolean }` and every caller discards it. That is not theoretical: production ran
  for two deploys inserting into a table that did not exist, recorded nothing, and reported
  nothing — the caps would have been silently inert had they already been enforced. The build-time
  migration check (`docs/decisions/015-schema-drift.md`) closes the cause that actually happened;
  it does not close the class. A connection limit, a permissions change, or a full disk produce
  the identical silence.

  The obvious fix does not work here. A module-level failure counter is **per serverless
  instance** — instances are created and discarded per request, so a count in memory is neither
  shared nor durable, and would read as zero almost always. Anything real has to live where the
  data does: a row, or a platform-level alert on the insert failing. Worth deciding alongside
  Milestone 4's usage dashboard, which reads the same table and would surface a stall naturally —
  a dashboard flat at zero is a signal, if someone is looking at it.

  Not fail-closed: refusing chat because an accounting row did not land would trade a metering
  gap for an outage, which is the wrong direction for a mechanism that exists to keep the demo
  answering.

- **The relevance floor is too permissive for real embeddings.** `MAX_DISTANCE = 0.6` was set
  as a guess (ADR 011 and `retrieval-config.ts` both say so) and could not be tuned earlier:
  there was no production traffic, and the fake embedder's distances carry no semantic meaning.
  First real evidence: on the deployed app, "how are you?" and "test" both cleared the floor.
  The model declined on its own, so nothing was fabricated — but the floor exists precisely so
  the model is never called for those, and every question that slips past costs a Gemini
  request, a round trip of latency, and control of the refusal wording. More importantly it
  weakens the guarantee's character: "structurally cannot fabricate" becomes "the model chose
  not to", which is the thing ADR 011 argued against relying on.

  Tuning needs a distribution, not anecdotes. That can be collected without breaking the
  logging rule — record the **top distance** for each query and whether it cleared, never the
  question text. The floor compares numbers; nothing about calibrating it requires storing what
  anyone asked. A few hundred samples would show where relevant and irrelevant questions
  actually separate, which is the before/after ADR 008 and ADR 011 both ask for.

- **Refusals from the model read worse than our own.** When retrieval returns weak passages and
  the model declines, it produces things like "The provided passages do not contain information
  to answer how I am" — stilted next to `NO_RELEVANT_PASSAGES_REPLY`. Worth a prompt line about
  _how_ to decline, in the same pass as the floor tuning. Fixing the floor reduces how often
  this path is reached, but does not remove it.

- **Questions about the product get refused, and they are the first ones people ask.** Observed
  across two fresh accounts: "how can I upload files?", "can you help me?", "okay bye" all
  produce "the provided passages do not contain information...". Each is a reasonable question
  with a real answer that simply is not in anyone's documents.

  Grounding is working exactly as designed here, so this is a product gap rather than a bug,
  and the fix is **not** to loosen the grounding rule — that is the guarantee. Options worth
  weighing: a refusal that points at the interface ("I only answer from your documents — the
  upload area is above"), or a small set of product answers the assistant may give without
  citing. The second is a bigger commitment than it looks, because it introduces a second
  source of truth the model can answer from, and the whole design rests on there being one.

  Note that "who are you?" already gets a self-description drawn from the system prompt, with
  no citation attached. That is acceptable and should stay: a question about the assistant,
  answered by the assistant, claiming no source. Belongs with Milestone 4's onboarding work.

- **The accessibility pass needs eyes, not only axe.** A citation chip once rendered in the
  same color as the bubble behind it — functional, correctly labeled, and invisible. Every
  component test passed, and axe would have passed it too: contrast rules compare text against
  its background, and that pair is a designed one. What failed was affordance, which no
  automated check measures.

  So "axe clean" as a Milestone 3 exit criterion should be read as a floor. The pass also needs
  a human looking at each interactive surface and asking whether it _reads_ as interactive —
  chips, the composer, the source panel's close control, the retry button in the error state.

## Deferred to Milestone 4 (product surface)

- ~~**An account page.**~~ Done in Milestone 4. `/account` carries the user's details, how they
  sign in, sign out, and account deletion — which moved off the header, where an irreversible
  action sat one stray click from a wordmark on every route with no room to say what it
  destroys.

- ~~**A navigation menu.**~~ Done in Milestone 4, alongside the account page — which is what
  made the third destination exist. The back link went with the change rather than surviving
  beside real navigation: it pointed at the same place the wordmark does, a redundancy its own
  comment already noted on the landing page.

- **Workspace membership and roles (owner / member / viewer).** Planned for Milestone 4 and
  **cut** — see `docs/decisions/016-workspace-membership-deferred.md`. Short version: the claim
  it would buy is already true and already proven by seven cross-tenant integration tests, and a
  role column whose only production value is `owner` adds an authorization branch no user can
  reach. Invitations would need email, which is itself deferred for want of a sender. The ADR
  records the seam so the shape is not re-derived: `findWorkspaceById` returns the caller's
  membership alongside the workspace, and `accessToWorkspace` stays pure and synchronous.

- **Multiple workspaces per user, and workspace management.** Planned for Milestone 4 and **cut**
  — same ADR. Needs a switcher, a create flow and a delete flow, and multiplies the surface of
  history, documents and the usage dashboard, each of which would have to answer "which
  workspace?". Additive whenever it is wanted; nothing in the schema rules it out.

## Branding

- **There is no mark, only a wordmark, and that is the current position rather than a gap.**
  The header sets "CiteSeek" as text in Audiowide. Two placeholder images preceded it — a raster
  "C" composed against the text "iteSeek", then an SVG that read "LOGO" — and both were worse
  than nothing: the first was a half-real lockup nobody kept noticing was provisional, and the
  second removed the product's own name from its own header.

  Text is also the cheaper position to hold. It follows the theme with no second asset and no
  `invert`, stays crisp at any density, and is selectable and searchable. A real mark should be
  added _beside_ it rather than replacing it.

- ~~**The favicons are still the mark the header no longer uses.**~~ **Done, 17 August 2026.**
  Both are now generated from `scripts/brand/mark.svg` — a geometric C in `--primary`, drawn in
  the repository rather than commissioned, so there is no stock-art question on a public
  all-rights-reserved repo. A unit test pins the mark's colors to the palette, since the PNGs
  are committed and nothing rebuilds them when a token moves.

  Two things the entry above got right and one it did not. Right: the old icons were a raster
  lockup on an opaque plate, and the tab disagreed with the page. Wrong: "not urgent, because
  both beat the create-next-app default" understated it — at 16px the magnifier, document and
  quote marks resolved to an illegible blob, which is the size a favicon is actually seen at.
  **The mark still does not appear in the header**, so the wordmark-only position below is
  unchanged.

  Worth recording about the brief that produced the original: the commissioned research report frames
  CiteSeek as a tool for **academic researchers** and benchmarks it against Google Scholar,
  Zotero and PubMed. Nothing in this project says that — the README says "AI document
  assistant", the demo fixture is a company handbook, and the positioning is EU-hosted and
  GDPR-first. The persona appears to be inferred from the word "citations". Re-brief before
  commissioning anything.

- **A logo asset, briefed against what the wordmark already gets for free.** Ask for
  transparency, vector, and a single-color variant explicitly. The reason is what both
  placeholders cost: the raster had no alpha at all, forcing a white plate in both palettes, and
  the SVG that replaced it only worked in dark because every fill was the same `#1A1A1A` — a
  mark carrying a brand color needs two assets or inline SVG on `currentColor`. Text needs
  none of that, so a mark has to earn its place beside it.

- **Trim the code comments across the codebase.** The convention going forward is that a comment
  explains the non-obvious — a coupling, a measured number, a defect prevented, a rejected
  alternative — and that everything else is noise. Much of the existing code predates that and
  carries paragraphs on things any developer knows.

  Worth doing as **one mechanical pass in its own commit**, not folded into feature work: mixed
  into a diff that also changes behavior, a reviewer cannot tell the two apart, which is the
  opposite of what a review-heavy project wants. The risk is deleting the sentence that was
  actually load-bearing, so the rule when cutting is to keep anything naming a number, a file, a
  bug, or **what a thing is not** — that last one is the easiest to lose and the most expensive.
  The paragraph in `proxy.ts` saying the proxy is _not_ the authorization boundary names the exact
  misconception behind middleware-bypass CVEs, and none of the other three would have spared it.

- **A `/contact` page, once a domain is bought.** The privacy page has to name somewhere an
  erasure request can go, and that currently points at the GitHub repository. It works, and it is
  the wrong anchor: a repo that goes private takes the policy's only contact route with it —
  the same failure as the sentence that once promised a link nobody had built.

  ~~**Waiting on a domain deliberately, because one purchase unblocks three parked items**~~ —
  **`citeseek.app` was bought on 4 August 2026**, so all three are unblocked: an address on a
  domain you control rather than a personal inbox scraped off a public page, the verified
  sending domain a transactional sender needs before a contact form can send anything, and the
  same sender that has magic-link sign-in parked above.

  ↳ **The sender is Scaleway, not Resend, 6 September 2026.** See _"Resend fails the residency
  rule"_ — Resend stores message content in the US whichever region it sends from.

  The old host redirects rather than disappearing: `cite-seek.vercel.app` answers **308** to the
  same path on `citeseek.app`. 307/308 rather than 302/301 because the older pair lets a client
  rewrite the method, and a permanent redirect is cached hard enough that a mistake outlives the
  fix — which is why it stayed temporary until a real sign-in confirmed the move. It did, and the
  promotion to **308** has since been made — verified 4 September 2026 on both `/sign-in` and
  `/api/auth/callback/google`.

  **A domain move breaks anything that registered the old origin with a third party**, which no
  redirect can repair: GitHub's OAuth App has one callback URL, it does not follow a redirect,
  and it rejects the mismatch _after_ the user has logged in — so the authorize step looks
  healthy and sign-in fails at the last hop. Auth.js needed nothing: it builds `redirect_uri`
  from the request host, so it followed the domain on its own.

  Ship the page with a plain address first and add the form after — a form that cannot send is
  worse than no form, because it looks like it works. When the form lands, the privacy page needs
  a paragraph for it: a contact form is a new personal-data flow, and this policy is specific
  about what it stores, for how long, and who reads it.

## Watching someone use it

**One cold reader, one finding, shipped.** A senior frontend engineer was given the URL and
watched, unprompted. She found the demo workspace immediately — the path in is fine. Then she
clicked the document row, and the filename, and the box around both, trying to open
`northwind-remote-work-handbook.pdf`. Nothing happened, because nothing was a control.

What she was after is the interesting part: she was not trying to read the handbook, she was
trying to find out **what it was about, so she would know what to ask it**. An empty composer
above a document whose contents you cannot see is a question with no visible answer space.

And there was nothing else to work from. The empty chat state said "Ask a question about your
documents" and stopped — no examples there or anywhere else, the refusal (ADR 017) listing
filenames rather than questions. In a shared demo the possessive was wrong too: they are not her
documents, and she had no way to learn what was in them. Clicking the document was the only move
the screen offered.

Shipped as: the filename opens the same side panel citations open, with the full extracted text
and no highlight. Not a new tab — the original file no longer exists to serve (ADR 009), so a
new tab could only render the same extracted text one navigation further away.

**From the same session**, three since closed and one still open:

- ~~**Example questions in the empty chat state.**~~ **Done — ADR 022.** There were none anywhere
  in the app, so this was new content rather than copy moved from somewhere. Three hand-authored
  questions on the seeded demo only, each chosen by embedding it against the fixture and checking
  the rank of the passage that answers it. Generated-per-document for uploaded workspaces stays
  parked below.
- ~~The empty state says "your documents" on a shared read-only demo.~~ **Done.** It said so in
  four places, not one — the empty state, the composer's label, its placeholder, and the
  screen-reader status. The demo now says "the handbook".
- ~~The row is clickable but does not _look_ clickable until hover.~~ **Done.** Worse than
  recorded: a touch screen has no hover at all, so on a phone the filename rendered identically
  to plain text. A panel icon now sits beside it on every device. A hover-conditional underline
  was built first and rejected — it left the affordance depending on a media query.
- Nothing tells you a document is readable _before_ you have a reason to want it. A one-line
  summary per document is the obvious answer and is a generation cost per upload, so it is a
  decision rather than a task. The demo's starter questions cover the reader this came from;
  they do nothing for a workspace someone uploads to, which is the case this would serve.

## Navigation

- ~~**Duplicate RSC prefetches on arrival.**~~ **Not a defect — measured wrong.** Arriving at the
  workspace fires 15 `?_rsc=` requests, and every route appears twice. The original entry read that
  as waste. It is not: Next 16 prefetches each route in two parts, one carrying
  `Next-Router-Segment-Prefetch: /_tree` for the route tree and one carrying the segment payload
  with a `Next-Router-State-Tree` header. Two requests per route is the design.

  Two things worth keeping from the investigation. The hypothesis that links were duplicated in the
  DOM (desktop nav plus mobile menu) was **wrong** — only `/sign-in` has two anchors, from the
  header button and the read-only card. And "eight requests" in the first note was undercounted
  because it was read off a partial trace rather than a full capture.

## Hosting, if the terms or the price stop fitting

- **Vercel Hobby is non-commercial only.** The same shape as the Gemini free-tier rule: a plan whose
  terms forbid the thing the roadmap plans for. A portfolio demo with no revenue is exactly what
  Hobby is for, so nothing is wrong today — but the first paying customer makes it a violation,
  and Pro is around $20/month. Worth knowing before an invoice makes the decision.

- **A single EU VPS would replace both Vercel and Neon**, and would strengthen the positioning
  rather than compromise it. Hetzner is a German company in German datacenters at roughly €5/month
  for app and database together — against ~$20 for Vercel Pro plus whatever Neon costs above free.
  The repo already runs Postgres with pgvector under `docker compose` locally, so the database half
  is a configuration change rather than a rewrite, and "EU-owned and EU-hosted" is a stronger claim
  than "EU region on a US provider".

  **The cost is not the hosting, it is what Vercel does for free.** Preview deploys per pull
  request, which this workflow reviews on; automatic rollback; the CDN; zero-config support for
  streaming and React Server Components; and `vercel.json`'s `db:check && build` gate, which is what
  currently stops a deploy landing against an unmigrated database. Each of those has to be rebuilt
  or given up, and giving up preview deploys is the one that would be felt daily.

  ↳ **Smaller than stated, 13 November 2026.** No pull request gets a Preview now: Vercel builds
  production alone, and a Preview is deployed by hand when one is wanted, as for a release's smoke
  test (ADR 006). Giving preview deploys up would be felt at a release, not daily.

  Middle options worth pricing before jumping: Railway, Render or Fly.io keep push-to-deploy and EU
  regions at roughly $5/month, and Supabase has a free tier with pgvector. Cheaper than Vercel Pro,
  more managed than a bare VPS.

  **Not urgent, and the trigger is a date rather than a number**: the first revenue, or the first
  month Hobby's limits actually bite. Until then Hobby is legitimate and free.

- **Neon's free tier suspends compute after inactivity**, which is a candidate explanation for
  "route changes take too long sometimes" — a demo with sporadic traffic means most visitors are
  the one who wakes the database. Measured warm, a `/demo` navigation is ~400ms end to end and the
  database round trip is 34ms; neither was measured cold. Worth doing before assuming the frontend
  is at fault: leave the site alone for an hour, then time the first load. ADR 024's progress bar is
  right either way, but it may be covering Postgres waking rather than Next being slow.

## Abuse: what is covered, and what is accepted

Reviewed 6 August 2026 rather than assumed. All three expensive routes enforce limits — chat,
upload, and the document **retry** endpoint, which is the one most easily forgotten because it
re-embeds a document that was already paid for once.

**Cost is bounded three independent ways**, and any one of them would do: the global daily cap
(800 requests, of which guests may take 600), the prepaid credit balance with auto-reload off, and
the spend cap on the Google account. An attacker cannot run up a bill.

**The 800/600 split is already the answer to half of this.** A guest flood can consume at most 600,
so 200 stay reserved for signed-in users and a bot cannot take down my own workspace
mid-interview. ADR 014 built that on purpose, and it holds.

### What is not covered

- **A day of demo availability.** Burning the 600 guest requests is cheap and denies the demo to
  real visitors until the window resets. Signed-in access survives; the thing a stranger clicks
  does not. This is the real remaining exposure, and it is **accepted** rather than solved.
- **Rotating IPs defeat the per-address limits outright.** Guests are keyed on
  `HMAC-SHA256(ip, AUTH_SECRET)` because `/demo` mints a fresh cookie per visit, so the address is
  the only stable handle there is. The global cap is the only backstop, which is the availability
  problem above restated.
- **A refused request is cheaper than an answered one, not free.** It still costs a Vercel function
  invocation, an auth check and a Postgres count query — all of which happen _before_ the limiter
  decides anything. A sustained flood therefore burns Hobby's invocation quota and wakes Neon
  repeatedly, neither of which the limiter can see.

### The one thing worth doing

**Vercel's Attack Challenge Mode**, available on Hobby, is a single toggle that puts a challenge in
front of traffic _before_ functions run — the one layer with nothing at it today. Free, and the
highest leverage available.

Nothing below that. A portfolio demo with no attackers does not need a WAF ruleset, and building
one would be diligence that reads as over-engineering. The defensible position is the one already
true: cost bounded three ways, guests unable to starve signed-in users, and a day of demo
availability knowingly at risk from an attacker with rotating addresses.

## Measured, 6 August 2026

- ~~**Neon's free tier suspends compute after inactivity.**~~ **Confirmed, and it does not need
  fixing.** Cold navigation to the demo workspace: **744ms**, and **1296ms** after a longer idle
  spell, against a warm median of **238ms** — a **3.1×** penalty. Real, and entirely covered
  by the 200ms progress bar. A heavier loading state at 1000ms was proposed and rejected on these numbers
  (ADR 024). Neon's paid tier removes the suspend; not worth it for a demo whose cold case is
  already under a second and a half.

- **Traffic baseline, before the link goes anywhere.** `pnpm db:usage` against production:
  3 distinct guest addresses, 56 guest requests, 2 signed-in users, 20 requests, across 8 days.
  Peak day 24 requests. Effectively all of it is me, the tooling, and one cold reader.

  Two things follow. There is **no organic traffic yet**, so any claim about how the product
  behaves under load is theory. And the usage caps are nowhere near binding — 100/day per guest
  and 600 global, against a peak of 24 — which is worth knowing before anyone tunes them. Re-run
  it after the walkthrough goes out; that is when the number means something.

  `ipHash` counts **addresses, not people**: a shared network is one hash and a phone changing
  network is two, so it is a floor on distinct visitors rather than a headcount.

- **`@types/node` is two majors ahead of the runtime.** `engines` says `node: 24.x` and CI runs
  Node 24; Dependabot bumped the types to 26 in #91 and nothing compared the two. Types describing
  Node 26 APIs against a Node 24 runtime means typecheck can pass on something that does not exist
  when it runs — narrow, but it is the same silent-mismatch shape as a lockfile holding three
  copies of one package. Pin the types to `^24` rather than moving the runtime: which Node version
  this deploys on is a deployment decision, not one a dependency bot should make.

- ~~**A nonce-based CSP, to drop `'unsafe-inline'` from `script-src`.**~~ **Shipped.** The App
  Router inlines the RSC payload as `self.__next_f.push(...)`, so the nonce is minted per request
  in `proxy.ts`, set on the _request_ headers for Next to read, and paired with `'strict-dynamic'`.
  The measured objection did not hold: a nonce forces dynamic rendering, but 23 of 25 routes were
  already dynamic from the theme cookie (ADR 018), so it cost nothing. The rest of the policy was
  already closed — `img-src` and `connect-src` at `'self'` are what stop a model-authored markdown
  image pointing at an attacker's host, an exfiltration path the `img` component override had been
  guarding alone.

- **Changes gated on `VERCEL_ENV === "production"` ship untested.** Preview deployments take the
  other branch by definition, so the production path is unexercised until it is live — which is
  how `trustHost` took sign-in down. Worth deciding once, rather than per change: either add a way
  to force the production branch on a preview (a `FORCE_PROD_CONFIG` escape hatch read alongside
  `VERCEL_ENV`), or treat any such gate as knowingly unrehearsed and say so at the point of the
  change. There is one such gate today and it has been reverted; the next one should not have to
  rediscover this.

## From a deep review, 6 August 2026

Ordered by value as the review ranked them. Items 1 and 2 are done; 3–6 carry an action and a
trigger rather than a schedule, and 7 is closed.

- ~~**1. The vector search's workspace filter cannot use the HNSW index.**~~ **Done.** `chunks`
  now carries `workspace_id`, and the retrieval transaction sets
  `hnsw.iterative_scan = relaxed_order` — the column alone fixed nothing, which the measurement
  in [ADR 026](decisions/026-scoping-chunks-by-workspace.md) shows directly. The regression test
  forces the HNSW-first plan rather than waiting for a corpus large enough to produce it, and
  fails without the fix by returning an empty list.

  What made this the review's largest finding is worth keeping in one sentence: the filter sat
  on a joined table, so an HNSW-first plan returned the globally nearest `ef_search` rows and
  discarded the foreign ones afterward — a small tenant in a large table silently under-retrieves,
  and the refusal that follows looks exactly like the relevance floor working. The two-plan
  analysis is in the ADR.

- ~~**2. One request can cost an unbounded amount, and the caps cannot see it.**~~ **Done.**
  `parseMessages` now bounds turns (100), total characters (200k) and the question itself (8k),
  with four integration tests — three that the outsized are refused, one that an ordinary question
  still is not, because a guard that refuses everything passes the first three. The gap it closed:
  the limiter counts _requests_, not size, so a single enormous turn passed a cap designed for a
  normal one.

- ~~**3. Chat tokens may go unrecorded when the reader closes the tab.**~~ **Not a defect,
  measured.** A reader who closes the tab mid-answer is still metered and the turn is still
  stored.

  **The reason is an absence:** `streamText` is given no `abortSignal`, so a client
  disconnect does not stop generation — it completes server-side, `onFinish` runs, and both
  writes land. Proven with a slow model — `fakeChatModel` now takes a chunk delay, because at
  the default `0` a probe cancels a stream that has already finished:

  | consumer            | `onFinish`                                        |
  | ------------------- | ------------------------------------------------- |
  | read to completion  | fires; a chat usage row and the whole turn stored |
  | canceled mid-stream | fires; a chat usage row and the whole turn stored |

  Not "full usage": the fake model reports **zeroed** token counts on purpose, so nothing
  here can check a token total and the test asserts the row exists and the stored answer is
  complete. Saying more than that would be the mistake this entry is already about.

  **What ships is the inverse of the action this entry proposed:** an integration test
  pinning the behavior, and a note in `route.ts` saying the signal is deliberately absent.
  Forwarding `request.signal` is the obvious improvement and is what would introduce the bug
  described here — verified by making that change and watching the test go red.

  Half the reason is the SDK's rather than ours: `createUIMessageStream` drains the model
  stream in a detached loop with no `cancel` handler, so a canceled response does not stop
  consumption either. An `ai` upgrade could remove that half without touching this repo.

  ↳ **13 October 2026: one did.** `ai` 7.0.127 cancels a merged stream when the consumer
  disconnects, generation with it, and this entry's test went red on the Dependabot bump —
  3 of 3, bisected to that patch. The route now calls `result.consumeStream()`, the SDK's
  documented way to finish server-side, so the guarantee rests on a call the route makes
  rather than on a loop the SDK left uncancelable.

  **The entry overstated its source.** The review said `onFinish` is "_not guaranteed_ to
  run", flagged that it could not check against the installed SDK — "treat it as _worth
  confirming_ rather than confirmed" — and named the exact experiment to settle it. This
  entry recorded it as fact, converted "confirm" into "fix", and dropped both the caveat and
  the test. It also lost two things the review said: that `persist` is affected as well as
  the usage row, and that the caps survive regardless because the embedding row is written
  before the stream opens. Written up in `docs/code-review-notes.md`.

  **One residual, unmeasurable from here:** if Vercel terminates the invocation when a
  client disconnects, `onFinish` never gets to run whatever the SDK does. That is platform
  behavior, and answering it needs production instrumentation rather than a test.

- ~~**4. Two writes on a read endpoint polled every two seconds.**~~ **Done.** Both sweeps on
  `GET /documents` now sit behind `atMostEvery` in `lib/sweeps.ts` — the stale-document sweep
  once a minute, the usage prune once an hour. Two sweeps at 30 polls a minute is **60 writes
  a minute, down to about one**.

  Neither interval costs anything real: a document is only presumed dead after 10 minutes, so
  a minute of extra latency before it is marked failed is inside the noise, and retention is
  counted in days. The gate is per process, so a warm instance carries it between requests and
  a cold one sweeps once — which is the right way round, since the poll is the thing being
  thinned and a cold start is already paying for everything else.

  **The gate takes the work rather than answering "is it due?"**, which a review argued for on
  two grounds and both hold. A predicate that mutates can be read twice and acted on once, so
  any later refactor that checks it in two places silently disables the sweep with no test
  failing. And the interval must only advance once the work _succeeds_: a sweep that throws
  would otherwise burn its window, and since this endpoint is polled only while a document is
  processing, the next window can be much later than the interval. It uses
  `performance.now()`, which is monotonic, so a backward clock step cannot leave the deadline
  in the future and hold the gate shut.

  The clock is injectable, so the behavior is seven unit tests with no real time involved, and
  the route test asserts five polls produce one sweep and a sixth after the interval produces
  two — with the clock moved _forward_ rather than reset, because resetting it would shut the
  gate rather than open it if anything above had polled.

- ~~**5. Ingestion writes embeddings one row at a time.**~~ **Done.** `setChunkEmbeddings`
  now issues one `UPDATE … FROM (VALUES …)` per batch instead of one per chunk.

  **The entry's own framing survived a measurement that looked like it would overturn it.**
  Timed against Neon, 32 chunks fell from 1062 ms to 71 ms and 200 from 6501 ms to 192 ms —
  which reads as most of the 1.80 s ingest, until you notice the round trip from this laptop
  is **31.6 ms**, and 32 × 31.6 ≈ the entire loop. A colocated function pays ~1-2 ms, so on
  today's documents the saving is tens of milliseconds. The cost was always latency × chunk
  count, and the case is the 600-chunk ceiling, exactly as written.

  Two things came with it. The batch is now **atomic** — previously a mid-batch failure left
  some chunks written, and resume relied on `listUnembeddedChunks` catching up. And a
  same-workspace ownership filter that had no test now has one: a single statement joining
  `WHERE id = v.id` will happily match another document's chunk.

  A review then pointed out that the rewrite had left a redundant `SELECT` beside it — the
  filter was still being applied in JavaScript, from a set built by a preceding round trip, on
  the hot path the change was priced against. It is `AND chunks.document_id = …` in the
  `UPDATE` now: three round trips down to two, and the isolation guarantee moved out of a JS
  `Set` and into SQL, where this project already says it belongs. Not taken: inlining
  `chunks.workspace_id` and dropping the document lookup entirely. That column is denormalized
  and can drift (ADR 026), so the workspace check stays on `documents`, the source of truth.

  **Follow-up:** the README's ingestion table was measured on the deployed app and predates
  this. Re-measure after it ships rather than editing the numbers on the strength of a local
  benchmark.

- ~~**6. The upload is fully buffered before its size is checked.**~~ **Done.**
  `declaredBodyTooLarge` refuses on `content-length` before `formData()` is reached, with a
  64 KB allowance because multipart wraps the file in a boundary and part headers. The
  post-read check stays and is still the authority: the header is client-supplied, and a
  chunked upload sends none at all.

  Three things it turned up that the entry did not predict. The route had **no integration test
  of any kind**, because `after()` throws outside a request scope — so the happy path was
  unreachable until that was stubbed. Too-large was answered with `400` in one place and would
  have been `413` in the other, so both now return `413`; one reason, one status. And the first
  attempt at the regression test asserted a race rather than a fact, which is written up in
  `docs/code-review-notes.md`.

- **7. Smaller things, and one that is already right.**
  - **The unused GIN full-text index — kept, which was the review's own second option.**
    The review offered either a migration dropping `chunks_content_fts_idx`, or a line
    recording that it is retained deliberately. **Taken: the second.** The answer path
    never queries it, but `pnpm eval:retrieval` issues the query it exists for, through
    `retrieveLexical` — which is how ADR 021 reached its table and how anyone would
    re-check it. ADR 021 also already priced the write and found it invisible: ingestion
    is one ~1.8s embedding call for a 51-page PDF, and a GIN insert beside that does not
    show. Its distinction between the index (ongoing cost) and `lexical.ts`/`fusion.ts`
    (free at rest) is correct and is why only the index was in question.
    **Unmeasured:** whether the planner picks the index at 51 chunks — at that size it
    probably does not, so the argument above rests on the write cost, not on the read.
    **Revisit if:** ingestion stops being API-bound (item 5 would do that), or a corpus
    arrives large enough for the index's size to be worth measuring. This entry stays so
    the finding is not re-raised as new.
  - **`GET /documents/[documentId]` returns the whole row**, including `contentText`, to
    callers that want metadata. **Action:** select explicitly. **Do it when:** the source
    panel is touched again.
  - **`countAllRequestsSince` runs on every admitted request** — already tracked in its own
    entry, no new action.
  - **`recordUsage` swallowing errors** is deliberate and documented. **No action** — the
    review agreed, and it is worth keeping the entry so nobody "fixes" it later.

None of 3–6 is user-visible today. Each becomes real at a different scale, and the review's
framing is right: this is where the current design stops holding as data grows, not a list of
defects.

## From a review of PRs #107 and #108, 7 August 2026

- **`Strict-Transport-Security` is absent from `next.config.ts`.** Two passes over the header
  set — the original hardening and the nonce CSP — added `X-Content-Type-Options`,
  `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy`, and neither added HSTS. It is
  the last gap in an otherwise complete set.

  **Check first, then act:** Vercel may already send it on the apex domain, in which case
  adding it in `next.config.ts` only duplicates a header. `curl -sI https://citeseek.app`
  answers it. **Do it when:** the answer is no — and note that `preload` is a one-way door,
  since removing a preloaded domain from the browser list takes months.

- ~~**`retrieveLexical` has no tiebreaker, so the eval is not reproducible to the last digit.**~~
  **Done**, 22 August 2026, on the second trigger: the follow-up rewrite will argue from
  `pnpm eval:retrieval`, and a stable sort is what makes "unchanged" mean something.

  It also gained the **first test this file has ever had** — it is off the answer path by design
  and excluded from the coverage thresholds, so nothing would have caught a reordering. Worth
  keeping: the obvious test, calling it twice and comparing, **passes without the fix**, because
  two identical queries in one session scan the same way. Only asserting the tied rows come back
  in id order fails, and it fails 3 times in 3.

  The original entry follows.
  It orders by `ts_rank_cd` alone; equal-ranked rows arrive in whatever order the scan
  produced. Moving the workspace filter onto `chunks` changed that order and moved lexical
  MRR@8 from 0.53 to 0.52 — one question sliding one rank, with `recall@8` unchanged.

  Harmless today: lexical is not in the answer path. It matters because an evaluation that
  wobbles between runs weakens every comparison made against it, and ADR 021's whole argument
  is a comparison. **Action:** add `chunks.id` as a final `ORDER BY` key. **Do it when:**
  `lexical.ts` is touched again, or before any future run of `pnpm eval:retrieval` is used to
  argue for a change — a stable sort is what makes "unchanged" mean something.

- **One unexplained E2E failure, recorded so a second one is not treated as the first.**
  `chat.spec.ts › when nothing relevant is found › says so, and cites nothing at all` failed
  once, on the first full run after installing Next 16.3.0. It then passed in isolation, on a
  full re-run, and on three consecutive runs of its own spec file — five clean observations
  against one failure, and the failure output was not captured.

  The leading guess is cold start rather than the retrieval change: it was the first request
  against a freshly built server and a suspended Neon branch, and the run logged "The
  destination stream closed early" from the web server. **No action** — a flake chased without
  a reproduction is a guess with a commit attached. If it recurs, capture the trace first, and
  note that this test is the citation-integrity guarantee, so it is the wrong one to learn to
  ignore.

  ↳ **It recurred, 8 August 2026, and the instruction above was not followed.** One test failed
  in a full run (95 of 96) and I re-ran before capturing anything, so which test it was is lost.
  Both sightings were the first run after a fresh build against a suspended Neon branch, which
  keeps cold start as the leading guess and is now the only thing supporting it.

  What the second one did establish is why there was nothing to capture: `playwright.config.ts`
  paired `retries: 0` locally with `trace: "on-first-retry"`, so **a local failure produced no
  trace by construction** — there is never a first retry to record. Now
  `retain-on-failure` off CI. The next recurrence leaves evidence whether or not anyone
  remembers to look for it, which is the only reason this entry gets to stay open.

  ↳ **Third sighting, same day, and the trace change paid for itself immediately.** Two tests
  failed, both on the refusal branch — "says so, and cites nothing at all" and "what the
  documents do cover". The captured page showed why: still "Searching the documents." with a
  **Stop** button and an empty answer. Nothing was wrong with the assertion; the request had
  not come back inside the 5s timeout.

  **Diagnosis, and it is not cold start.** Locally `workers` is unset, so Playwright runs ~8
  browsers on 16 cores, `fullyParallel`, all against the **remote** Neon branch `.env.local`
  points at. CI runs `workers: 1` against a Postgres container on the same machine. And the
  refusal branch is the slowest one in the route: it alone adds `countSearchableChunks` to
  tell "nothing matched" from "nothing indexed". Eight workers, one remote database, the
  branch with the extra round trip, a 5s ceiling.

  Confirmed by running the same suite serially: **96 passed with `--workers=1`**, having just
  failed twice in parallel.

  **No config change.** Serialising locally costs 35s → 1.5m on every run to fix an artifact
  CI cannot have, and raising the timeout would hide it rather than fix it. What was missing
  was the diagnosis, and this is it: **a local E2E failure on the refusal path is contention
  until proven otherwise — re-run with `--workers=1` before believing it.** That is also the
  answer to the earlier worry about learning to ignore this test: it is not ignored, it is
  explained.

## ~~A coverage threshold nothing runs~~, 11 August 2026

**Fixed, 12 August 2026.** `lexical.ts` excluded with a written reason, which puts `lib/rag/**`
at 90.51%, and CI's unit step now runs `test:coverage` instead of `test` — the same suite with
the v8 provider attached, so the bar is evaluated rather than described. One correction to the
diagnosis below: it says nothing imports the file. Nothing on the **answer path** does, which
is the part that matters, but `scripts/eval-retrieval.mts` imports it as
`await import("../lib/rag/lexical.ts")` — an explicit extension, which is why more than one
grep for it has come back empty. That is the difference between deleting the file and
excluding it, so the wrong version should not stay on the record.

Found while adding `lib/local/**` to `vitest.config.ts`'s thresholds: **`pnpm test:coverage`
has been failing, and no pipeline runs it.** CI runs `pnpm test`, `pnpm test:integration` and
`pnpm test:e2e` — coverage is a local command nobody had a reason to type.

```
ERROR: Coverage for branches (85.83%) does not meet "lib/rag/**" threshold (90%)
```

Reproducible on `develop` at `f0e8a8b`, so it predates local mode and is not caused by it.

**The cause is one file, and it is dead on purpose.** `lib/rag/lexical.ts` is at **0 of 6
branches**. It is the hybrid-retrieval implementation [ADR
021](decisions/021-hybrid-retrieval-measured-and-not-shipped.md) measured and rejected —
nothing on the answer path imports it, and it is kept as the evidence behind that decision.
The coverage glob counts it as production code anyway. Every other file in the directory is at
or near the bar:

| File                            | Branches      |
| ------------------------------- | ------------- |
| `lexical.ts`                    | 0/6 — **0%**  |
| `extract.ts`                    | 10/13 — 76.9% |
| `chunking.ts`                   | 31/35 — 88.6% |
| `eval-metrics.ts`               | 19/21 — 90.5% |
| `embeddings.ts`, `normalize.ts` | 11/12 — 91.7% |
| `fusion.ts`, `vector.ts`        | 100%          |

Excluding `lexical.ts` puts the directory at **90.35%**, over the line without writing a test.
That is the honest fix: the config already excludes `ingest.ts` and `retrieve.ts` with a
written reason, and "retained as the record of a rejected decision, on no code path" is the
same kind of reason. The alternative is deleting the file, which ADR 021 makes safe — the
measurement is in the ADR, not in the module.

**The larger item is the gate, not the number.** A threshold no workflow evaluates is
documentation, and this one silently stopped being true at some point nobody can name. Either
CI runs `test:coverage` or the thresholds should stop claiming to be enforced. Running it in CI
is cheap — it is the same unit suite with the v8 provider attached.

Not fixed on the local-mode branch: unrelated to that work, and a config change that turns a
job red belongs in a commit that is about the job.

## ~~Local mode stores offsets but not the text they index into~~, 11 August 2026

**Done, in the slice this entry said to do it in.** `LocalDocument.text` is written in the same
transaction as the chunks, and `lib/local/text-loader.ts` slices it for the source panel — so a
local citation resolves by the same offsets a cloud one does, which an E2E asserts with **zero**
requests to `/api/w/`. The pinning question this entry asked for is answered there.

Found by a review of the local-mode slices. `lib/local/ingest.ts` keeps each chunk's
`startOffset`/`endOffset`, and discards `extracted.text`; `LocalDocument` has no field for it.

That is fine for what shipped — nothing renders a local citation yet — but it is a hard
dependency for the slice that does. `components/chat/source-panel.tsx` resolves a citation by
slicing the **canonical document text** with those offsets, which is why the server writes
`contentText` before the chunks. Offsets alone address a string that does not exist locally,
and re-deriving it would mean re-parsing a file the browser also does not keep.

**Do it in the slice that renders local citations, not before**: add `text` to the stored
document, write it in the same transaction as the chunks, and the pinning question becomes
whether a local highlight lands on the same characters a cloud one does. The offsets test in
`lib/local/ingest.test.ts` says so in its comment rather than asserting it, deliberately —
there is nothing yet to assert against.

## Vercel Speed Insights: declined for now, 11 August 2026

Vercel suggests adding `@vercel/speed-insights`. Not taken, and the reason is not technical —
it is served same-origin, so the CSP would likely cope.

`app/(marketing)/privacy/page.tsx` states "There is no analytics, advertising or third-party
tracking." Speed Insights is analytics. Adding it makes a published privacy claim false, and
this project's rule is that the page changes in the same commit as the thing it describes,
never after ([ADR 025](decisions/025-paying-for-the-model-tier.md)).

The trade as it stands: a clean and unusual claim, against field data there is almost no
traffic to populate. The README's hand-measured TTFT and Lighthouse numbers already carry the
performance story.

**Revisit if the site gets real users.** Doing it properly then means one commit carrying: the
component, the privacy page's "what is never done" list, a line in the processor list naming
Vercel as receiving visitor metrics, and a check that the nonce reaches the injected script.

## Landing and branding, raised 12 August 2026

Four things noticed while reading the deployed site. The first three are design work; the
fourth is a defect with a diagnosis.

- ~~**A logo mark, and real icons.**~~ **Icons done, 17 August 2026** — drawn as vector in
  `scripts/brand/mark.svg` and rendered by `pnpm brand:icons`. The prediction here was that a
  32px mark and one sitting on an image are different designs; that held, and the icon was
  drawn for the small size alone. Whether the hero reuses it is now genuinely open rather than
  assumed. Still no symbol in the header.

- ~~**A hero image behind the landing headline.**~~ Currently type on a flat background. The
  constraint that decides the approach: `img-src` is `'self' data:` and ADR 032 keeps remote
  hosts to model weights, so this is a self-hosted asset, not a stock URL. It also has to
  survive both palettes and keep the headline at WCAG AA against whatever sits behind it —
  which is the part that usually fails, and which `paintedColorsOf` in `e2e/a11y.spec.ts`
  can measure rather than eyeball.
  **Done, 18 August 2026** — drawn rather than photographic, and placed beside the headline
  rather than behind it, which sidesteps the contrast problem entirely instead of measuring
  its way through.

- ~~**A sticky header, possibly translucent with a blur.**~~ `components/site-header.tsx:94` is
  `border-b` and nothing else. Two things to check if it becomes `sticky top-0`: the skip
  link must still land correctly, and `backdrop-blur` over a hero image is exactly where
  text contrast stops being a constant — the same measurement as above.
  **Done, 18 August 2026** at 85% opacity, contrast measured rather than eyeballed. Both
  concerns were real: the skip link needed `scroll-padding-top`, and the sticky band cost four
  `target-size` failures — each has its own entry below.

- **Still open. The usage table's bars drift left-to-right between rows.** `usage-view.tsx:115` puts the
  bar in the row-header cell beside the date, in a `flex items-center gap-2`. The numeric
  `<td>`s carry `tabular-nums`; **the date `<th>` does not**, so `2026-08-11` and
  `2026-08-09` occupy slightly different widths and every bar starts at a slightly different
  x. Two fixes, and they are not equivalent: `tabular-nums` on the date is one class and
  keeps the bar as an inline annotation, while giving the bar its own `<td>` aligns it by
  construction and is arguably better semantics — a `<th scope="row">` should identify the
  row, not carry data. The second needs a header cell for the new column, and an empty `<th>`
  is not free for a screen reader reading the table.
  **Done**, 20 August 2026, with the first: one class on the date. Measured by reading the bars'
  left edges — `171 171 170 171 171 171 171 171 167`, three distinct positions across 4px, against
  a single 172 after. The second was not taken: the bar is `aria-hidden` decoration of the Calls
  figure, so a column of its own would claim it is a datum the table reports.

## Local mode, found in review of the answering slice, 12 August 2026

Most of what this section listed was fixed in the follow-up; see
[ADR 034](decisions/034-answering-on-the-gpu.md). Two things were not.

- **The tokenizer is rebuilt for every question.** `generateLocally` calls
  `AutoTokenizer.from_pretrained` per turn, re-reading and re-instantiating 6.7 MB, when the
  pipeline returned by `loadChatModel` already carries one. Taking it from there means
  typing the pipeline as more than a call signature, which is why it keeps being deferred.

- ~~**The consent gate re-asks on every mount.**~~ **Fixed.** The question this entry said had
  to be decided first was the whole of it: `loading !== null` means a download _started_, so a
  two-state answer would have rendered the chat over weights still arriving. `chatModelStatus()`
  reports `idle | loading | ready` instead, and a mount arriving mid-download rejoins the running
  promise rather than starting a second — with no `aria-valuenow`, because the callback carrying
  the real byte count belongs to the mount that began it and inventing a number would be worse
  than admitting the percentage is unknown.

## ~~The worked example leaks into answers~~, 12 August 2026

**Fixed the same day — [ADR 035](decisions/035-where-the-worked-example-goes.md).** The example
moved into the system prompt and is now built from the retrieved passage; `cite` no longer
mentions an office, and real questions still carry clickable chips. The entry stays for the
reasoning. The unrelated paragraph at the end of it is still open.

Found in manual testing against a real CV, and it defeats the guarantee the project is built
on. `MARKER_EXAMPLE` in `lib/local/generate.ts` is sent as real `user`/`assistant` messages
between the system prompt and the question. Asked "you forgot to add the citation", the 0.5B
model replayed the example's assistant turn verbatim — "It closes at six" — renumbering the
marker to `[2]`, which **resolves**: the chip opens a passage of the reader's own document
that has nothing to do with the claim.

A wrong answer is survivable. A wrong answer wearing a citation that opens cleanly is the
failure [ADR 011](decisions/011-retrieval-and-citation-strategy.md) exists to prevent, because
the citation is what a reader checks it with.

**It reproduces on one word.** Asking `cite` returns "The passage [1] says the office closes
at six" every time — that is the example's _user_ turn, so the model is not merely echoing the
answer, it is treating the pair as retrieved material and answering out of it. Generation is
`do_sample: false`, so this is deterministic rather than unlucky. Whatever replaces the example
has to be checked against `cite`, `citation` and `cite again` specifically; a normal question
was never what exposed this.

**The fix to try**: move the example inside the system prompt as delimited illustrative text
rather than conversation turns. [ADR 033](decisions/033-answering-locally.md) measured the
system prompt with **no example** producing no markers at all; an example _within_ the prompt
was never tried, so this is not re-running a failed experiment. The regression probe is the
question that triggered it — "you forgot to add the citation" — and the bar is markers still
appearing on ordinary questions.

Related and separate, because it is model capability rather than prompt construction: asked
"do you use webgpu?", the model answered "Yes, I can run GPU code on my device" with no marker
and no refusal. Retrieval had cleared the floor on some chunk, and the model then answered from
its own knowledge against a system prompt that says it has none outside the documents —
including about this app. Worth considering whether an answer containing no marker at all
should be surfaced differently, since that is detectable where a plausible-looking leak is not.

## ~~An unresolvable citation is inert, and nothing says why~~, 12 August 2026

**Fixed — [ADR 036](decisions/036-saying-why-a-citation-did-not-link.md).** The invented numbers
are named under the answer, and the note says "unsupported" rather than "error", because nothing
failed. Its sibling — an answer citing nothing at all — took a second attempt and is
[ADR 037](decisions/037-an-answer-that-cites-nothing.md).

Found the best way possible: in production, on a real CV, by the person who wrote the rule.
The 0.5B model answered "Lucian developed React frontend applications [2]" when one passage
had cleared the floor, so there was no source 2. `linkCitationMarkers` did exactly what
[ADR 011](decisions/011-retrieval-and-citation-strategy.md) requires and left the marker as
literal text rather than linking it to nothing.

Then the reader typed "that citation is not clickable" — and the reader was me, the author of the
guard. **The property held and communicated nothing.** A dead number is indistinguishable from
a broken button, so the one moment the system catches a model inventing a source is the moment
it looks most broken.

Worth being careful with the fix. Styling every unresolved marker as an error would put a
warning in front of readers for something that is working, and on the cloud path it is rare
enough that nobody has hit it. The options, roughly in order of how much they claim: a muted
style with a `title`; a footnote under the answer naming how many markers did not resolve; or
counting them and treating a high rate as a signal about the model rather than the answer.
Any of them needs a decision about whether this is addressed to the reader or to us.

## ~~Follow-up questions retrieve nothing~~, 12 August 2026

Same session. "Where did he use React?" answered; "where?" and "at which company?" both
refused, because `questionFrom` embeds the last message alone and a two-word follow-up carries
no retrievable meaning. The refusal copy is then actively misleading — it suggests rephrasing
or that the document may still be processing, when the truth is that the question was
understood only in a context retrieval never saw.

**This is not local-only, and that is the part worth being careful about.** The chat route
retrieves on the latest question too, so this reaches cloud mode — the default path, which
carries no experimental label. Deferring it is a decision about priority, not something the
`/local` badge covers, and the release notes should not imply otherwise.

Two fixes, and they are not alternatives — the second is worth doing whether or not the first
ever happens.

**The full fix: rewrite the query against the recent turns before embedding.** "where?" becomes
something carrying its own subject, and retrieval sees what the reader meant. A real feature
with a measurable before and after: the evaluation harness already scores recall over the golden
set, so a rewriting step can be shown to earn its place rather than argued for. It also has a
failure mode worth measuring — a rewrite that invents a subject retrieves confidently wrong
passages, which is worse than refusing.

**The quick fix: stop the refusal blaming the document.** It currently offers "check that the
document you have in mind has finished processing", which is false here and sends the reader to
inspect something that is working. A refusal that misdiagnoses is worse than a blunt one. The
wording should allow that a short follow-up may need naming its subject again — one sentence,
no retrieval changes, and correct regardless of what happens to the full fix.

**The quick fix is done**, 22 August 2026. The advice moved rather than being reworded: the
streamed sentence now states what happened and stops, and the panel below — which already branched
on the reason — carries the diagnosis. So the false half is gone from the `no_documents` case as
well as the follow-up one, where it had been showing for both.

The follow-up hint is on the `no_relevant_passages` branch only. Saying it where nothing is indexed
would be its own misdiagnosis, and a test pins that it does not appear there.

↳ **The hint's own claim went stale, 23 August 2026.** It read _"only the last question is searched,
not the conversation"_, which the rewrite ([ADR 044](decisions/044-rewriting-a-follow-up-only-after-it-fails.md))
made false: a follow-up that retrieves nothing is now expanded from the conversation and searched
again. The copy says so, and still asks for the subject — because the expansion can miss, and that
is the case a reader is looking at when they read it.

↳ **Closed 31 August 2026.** The full fix reached both modes: cloud rewrites with a model
([ADR 044](decisions/044-rewriting-a-follow-up-only-after-it-fails.md)), local joins the previous
turn and searches again ([ADR 048](decisions/048-a-follow-up-that-costs-no-generation.md)). The
entry warned that deferring this was "a decision about priority, not something the `/local` badge
covers" — it is no longer deferred in either place.

~~**The full fix stays open.**~~ **Shipped in both modes; see the closure note above.** Its
prerequisite was recorded as met when `retrieveLexical` got a tiebreaker, and that was wrong until
22 August 2026: the tiebreaker was `chunks.id`, and ids are minted per ingest while the harness
re-ingests the corpus on every run. Runs are comparable now that ties break on filename and chunk
index.

**Measured, 22 August 2026, before building anything.** `FOLLOW_UP_SET` in `eval/golden-set.ts` is
ten information needs written twice — as a reader types them after a previous turn, and as they
would have to be written to stand alone. Scored against the same corpus, vector alone, with the
relevance floor off:

**recall@3 is 0.70 as asked, against 1.00 standalone.** Three of ten fail, and the standalone
column being a clean 1.00 means a perfect rewrite recovers all three — that is the ceiling, not a
guess. The floor being off is the caveat: the product puts a 0.40 floor in front of this, so a row
scoring 1.00 here can still be refused. `eval/distances.json` now records the closest distance for
each typed form, so that costs nothing to check — nine of the ten clear 0.40, and only "why?" at
0.407 is refused before retrieval is scored at all.

**Carrying a term does not predict the outcome.** "in writing?" holds a word straight out of the
passage it wants and scores 0.00; "who handles it then?" and "how much is it?" carry nothing
discriminative and score 1.00 — on a three-document corpus where one passage is the only one about
an amount. So the rewrite is worth roughly **three questions in ten**, and the wording of a
follow-up does not say which three.

**The set was rebuilt, because the first version could not have failed.** Five of its ten cases
expected the very sentence answering their own context turn, which scores 1.00 whether or not the
follow-up was understood — a case measures nothing unless its passage is one the previous turn
would not already have retrieved. A six-case version before that scored 0.83 for a related reason:
five of the six carried a discriminative term, because those are the follow-ups that come to mind
when you are writing examples rather than watching someone type. A mean over a set the author chose
is only as honest as the sampling, and the per-row table is in `eval/report.md` for that reason.

## ~~An answer that cites nothing at all~~, 12 August 2026

**Fixed — [ADR 037](decisions/037-an-answer-that-cites-nothing.md).** The deadlock below was
self-inflicted: every wording tried said something about the answer's _quality_, which needs to
know whether a sentence is a claim or a refusal. Stating only what happened — nothing here is
cited, and a refusal is expected to cite nothing — is true in both cases and needs no such
judgement. What remains open is the harder half, kept below the rule about resolving citations:
a marker that resolves proves the passage was retrieved, not that it supports the sentence.

The worse half of [ADR 036](decisions/036-saying-why-a-citation-did-not-link.md), split out
because the fix is not obvious. Asked "how many files can i upload?", the local model answered
**"you can upload up to 2 files"** — false, specific, confident, and carrying no marker. Rule 2
of the system prompt requires a citation on every factual claim, so this is a rule violation
with no artifact: nothing renders oddly, nothing is inert, and the reader has no signal at all.
The inert marker ADR 036 explains is the _detectable_ case; this one is invisible.

Counting resolvable markers is trivial. The difficulty is that **an uncited answer is sometimes
correct**: rule 4 says never attach a marker to a refusal, so a model that writes "the documents
do not cover that" is behaving exactly as told. A flat "this answer cites nothing" warning would
fire on the honest case as often as the fabricated one, and a warning that cries wolf on correct
behavior is worse than none — which is the same lesson the inert marker taught.

What would need deciding: whether a refusal is distinguishable from a claim without asking a
model to judge (the refusal path already emits `data-refusal`, so a _model-written_ refusal is
the only ambiguous case), and whether the answer is to warn, to re-prompt, or to treat a high
uncited rate as a signal about the model rather than about any one answer.

Related, same session, same root: "do you use webgpu?" answered "Yes, I can run GPU code on my
device", and "i can't see anything related to that on my pdf" produced a paragraph about code
quality metrics opening with "I don't have access to your PDF" — which also breaks rule 7's
"never describe your inputs". All of it is a 0.5B ignoring the prompt, none of it reachable on
the cloud path, and all of it an argument for what `/local` is labelled as.

## ~~The first demo chat after a cold start loses a race~~, 12 August 2026

**Partly fixed — `e2e/global-setup.ts`.** Two wrong diagnoses before that one, kept below because
the wrong ones are the useful part. Two consecutive cold builds then passed 122/122 where five in
a row had failed. The stale-build note at the end is still open.

↳ **13 August 2026: the warm-up was not the whole story, and "cold start" was the wrong name.**
The same three `chat.spec.ts` tests failed twice in a row on a _warm_ build, each showing
"Searching the documents." with a Stop button — a request in flight, not an error. They pass
individually, and the suite passes **126/126 with `--workers=1`**.

The line that explains it is in `playwright.config.ts`:

```txt
workers: process.env.CI ? 1 : undefined,
```

**CI runs serially and cannot hit this. Locally Playwright defaults to half the cores** — eight
here — so eight browsers put concurrent chat requests through one Next server and one Postgres,
and the slowest of them lose a 5 s expect. It got worse the day the machine had less free memory,
which is the tell: the failures track load rather than anything in the code.

So the warm-up is still worth having — it removed a real first-request cost — but the residual
failures are a local parallelism setting, not a defect. What is left to decide is whether local
runs should cap workers (reliable, roughly twice the wall clock) or keep the default and accept
that a local red is sometimes about the machine. The second is what the repository does today,
and it is the option that trains you to ignore a red suite.

`chat.spec.ts:99` ("says so, and cites nothing at all") failed four times across one afternoon
and passed on every re-run and in isolation. Treating it as noise was wrong; it has a shape.

Every failure came on the first full-suite run after a fresh `pnpm build`, and none on a re-run
against the same build. The saved snapshot shows no error state — the trailing `- alert` in it
is Next's route announcer, which is empty on every page — only the refusal text missing after
the 5 s `expect` timeout. So nothing failed; the first request to a just-started server did not
answer inside five seconds.

Worth confirming before fixing, because the obvious remedy is the wrong one. Raising that one
timeout hides whatever the cold cost actually is, and this suite is the only place the number
would ever be noticed — `webServer.timeout` already allows 120 s for the server to accept
connections, which is not the same as being ready to serve a route that touches the database.

↳ **What it actually was, after two wrong answers.** First guess: the route needed warming, so
`/demo` was fetched before the suite. It failed again, and worse — two tests instead of one.
Second guess: the first vector search paying for the HNSW index, since both failures were the
refusal tests, the only ones asserting on retrieval's own reply with no streaming to wait
behind. A warm chat POST was added, and the chat spec alone then passed on a cold build in
15.7s — but the full suite still failed.

The measurement that ended it: the warm-up reported `chat 200 in 592ms`. Retrieval was never
slow. The cause is that `fullyParallel` starts every worker the instant a build finishes, and
all twelve routes meet their first request simultaneously on a machine still busy from the
build. One warm path cannot help when the others are cold. Warming the routes the suite opens,
sequentially, fixed it.

**Both wrong guesses were plausible and cheap to disprove, and neither was disproven by
thinking harder.** The `592ms` line is what settled it — the same lesson as the unpdf worker
in the entry above: run the cheap measurement before reasoning further.

Related and separate: **`webServer.command` is `pnpm start`, so Playwright serves whatever
`.next` already exists and never builds.** A local `pnpm test:e2e` after an edit silently tests
the previous build — which happened repeatedly during this session and produced one confident
"the test fails" report against a bundle from another branch. CI builds first, so its results
stand. Either the command should build, or the docs should say `pnpm build && pnpm test:e2e` is
the only sound local invocation.

## Improving what the local model answers, 14 August 2026

`Qwen2.5-0.5B-Instruct` answers badly enough that it needed a label. Recorded here because the
transcripts that showed it will not survive this session, and because the order matters more
than the list.

Measured, on the seeded handbook, all with a passage retrieved and cited:

| question                               | answer                       | document says |
| -------------------------------------- | ---------------------------- | ------------- |
| "How many days of annual leave…?"      | "Employees receive [1] days" | 28 days       |
| same, pushed with "one working day?"   | "two days"                   | 28 days       |
| "…hint: answer is 28"                  | "Annual leave is 28 days"    | 28 days       |
| "you are wrong, document says 28 days" | one paragraph, then a loop   | —             |

The last of those is fixed ([ADR 033](decisions/033-answering-locally.md)); the first three are
the model. Note the shape: it answers correctly only when the question already contains the
answer, which is the signature of a model doing pattern completion rather than reading.

**Step 1 is done, 28 August 2026: `pnpm eval:local-answers`.** Eight questions whose answer is one
specific value, the correct passage handed to the model rather than retrieved, so a wrong answer is
the model's. No provider and no database — free to run, minutes to finish.

**4/8 grounded on the answering passage alone, 2/8 on the eight a reader actually gets, 0/8 cited.**
Transcripts in `eval/local-answers.md`.

↳ **Superseded 29 August 2026 by a 24-question set. Do not quote 2/8.** Everything below this arrow
is the eight-question run and is kept because the reasoning about it is still right; the fractions
are not comparable, and the reason is the first finding of the larger set.

**Swept 1, 2, 3, 4 and 8, and the passage count is not the lever.** The harness runs local mode end
to end — local embedder ranks, local model answers — and reports both halves at every count, because
they move in opposite directions.

| passages | grounded | answer retrieved |
| -------- | -------- | ---------------- |
| 1        | 2/8      | 4/8              |
| 2        | 3/8      | 6/8              |
| 3        | 2/8      | 8/8              |
| 4        | 2/8      | 8/8              |
| 8        | 2/8      | 8/8              |
| oracle   | 4/8      | by construction  |

Grounding is flat. What moves is retrieval: at one and two passages the answering chunk is often not
returned at all, so cutting the count trades a distraction problem for a worse one. 2/8 against 3/8
is a single row out of eight and is not a turn.

**An earlier version of this entry said "one passage grounds 4/8 where eight grounds 2/8". That was
wrong**, and wrong in an instructive way: it read the _oracle_ column as "one passage". The oracle
hands the answering chunk over; top-1 **retrieved** grounds 2/8. Two different quantities under one
heading, which is the mistake this file has now recorded at least three times.

What survives is narrower and still worth having. At three passages and up the answering chunk is
retrieved every time, and grounding stays 2/8 while the oracle on the same chunk reaches 4/8 — so
distraction does cost about two rows, and reducing from eight to three does not buy them back. Any
distractor seems to cost what seven do. Per-row results are also non-monotonic — one question is
right at 1–4 and wrong at 8, another right at 1, 2 and 8 and wrong at 3 and 4 — and since two runs
of this model agreed row for row, that is behavior rather than noise.

So the lever is not the count. It is retrieval good enough that one passage suffices, or a model
that does not lose an answer sitting in front of it.

**The sweep is now behind `--sweep`**, since re-confirming it cost three runs of every question: a
default run is 3.1 minutes against 9.2. `cited` is recorded at every count now rather than only on
the oracle, and it reads **0/8 at eight passages as well as 0/8 on the oracle** — so the zero is not
about the count.

**Nor is it the shape of the question, which was the cheap explanation.** Every question in
`LOCAL_ANSWER_SET` wants one value, and "90 days." has nowhere to put a marker — while ADR 033 saw
markers on prose. So the harness now also runs eight `GOLDEN_SET` questions, which are deliberately
phrased away from the documents' words, down the same CPU path. **0/8 cited, 0 refused**, and the
answers are recorded so this is checkable rather than asserted: several are full sentences — "No, you
cannot push a ticket up the chain more than once." — with an obvious place for a marker and none in
them.

That leaves two candidates, and neither is cheap: the CPU-versus-WebGPU device, or a regression since
ADR 033 measured this. Both need the model running in a browser to tell apart, which is the fork in
`CI never runs the real local model`. Worth separating there: _measuring_ markers needs a browser
once, while _regression-testing_ generation needs a small model always — the first is a hand-run tool
in the family of `eval:retrieval` and `perf:lighthouse`, and does not touch the E2E suite's rule
about provider networks.

### Measured in a browser, 29 August 2026: it was never the device

`pnpm eval:local-markers` drives `/local` on WebGPU — real page, real retrieval, a fresh browser per
question because `useChat` sends the whole history and the Node harness asks each question cold.

|               | browser, WebGPU | Node, CPU, 8 passages |
| ------------- | --------------- | --------------------- |
| grounded      | 13/24           | 11/24                 |
| answers cited | 2/24            | 1/24                  |

**Both chips are the defect, not the fix.** "The oil needs changing every 1 years" and "The torque
takes 2 Nm", where the manual says 2,000 operating hours and 210 Nm — the marker standing where the
number belongs, which is [ADR 038](decisions/038-a-citation-that-cannot-be-read-as-content.md)'s
problem and the same shape as this entry's own opening transcript. Both scored ungrounded, so the
citation and the wrong answer are one event. **Citations that support the claim they sit in: 0 of
24** — a reading of two transcripts, not a number any harness produced, which is why it is written
here rather than in the table.

**ADR 033's "one worked example fixed it" is withdrawn there.** The better reading of all three runs
is that the example taught the model that a bracketed number is a thing answers contain, not that a
claim needs a source. Markers appear; they never point.

**The grounding column does _not_ say the device is irrelevant, and an earlier draft of this entry
claimed it did.** The two runs do not retrieve alike: `lib/local/retrieve.ts` drops anything past
`maxDistanceFor("local")` _before_ taking `RETRIEVAL_LIMIT`, while `scripts/eval-local-answers.mts`
takes the top eight with no floor. So the browser answered from some smaller number of passages, and
this entry's own sweep puts three passages at 15/24 against eight at 11/24 — which brackets the
browser's 13. Device and passage count are confounded, and 13-against-11 cannot separate them.

Fixing that is cheap and worth doing before the next model comparison: give the Node harness the same
floor, or have the browser record how many passages each answer actually got. Until then the citation
result stands on its own — it is zero at every passage count measured, so no floor explains it — and
the grounding comparison is indicative only.

Two things the numbers alone do not carry:

- The wrong answers are not vague, they are confidently wrong. "Emergency repairs are attended within
  24 **days**" where the document says hours; "there is no specific number of days mentioned in the
  passage" where it says 30; the deposit answered correctly and then explained as rent "multiplied by
  the number of days available for registration", which is arithmetic on nothing.
- The right answers are mostly the passage read back. "30 minutes for Severity 1, two hours for
  Severity 2…" is the sentence itself. That is consistent with the pattern-completion reading above
  rather than against it.

**0/8 cited is the surprise, and it is confounded.** ADR 033 records the worked example fixing marker
emission, measured in a browser on WebGPU; this harness runs Node, which has no WebGPU and takes
`cpu`. Same weights, different execution provider. So the citation number is not yet evidence about
the product — what it is, is a reason to re-measure markers where they actually run. Grounding is the
number to trust from this run, and it is the one steps 2–4 are for.

**This one is reproducible**, unlike the Gemini rewrite measured the same week: two runs agreed on
all eight rows, which matches ADR 033 finding `repetition_penalty` byte-for-byte identical. So a
single run here is evidence, where a single run there was not.

**Two defects in the scorer, both found by running it.** A plain `includes` scored "up to 25% of the
total cost" as containing "5%" — the cap read as the rate, from the same sentence — so matching is on
a digit boundary now. And two of the eight were yes/no questions where a value was demanded: one
answered "No." correctly and scored wrong, the other answered "Yes" incorrectly and scored wrong for
the wrong reason. Both replaced with value questions, and the type now says such questions do not
belong.

### The set grew to 24, 29 August 2026

Eight questions was too few to be a measurement, and the three documents were not evenly asked
about: `harbourline-equipment-manual.md` contributed **none** and sat in the corpus purely as a
distractor. Twenty-four now, nine of them the manual's.

**17/24 grounded on the answering passage, 11/24 on the eight a reader gets, 1/24 cited.**

↳ **Every oracle figure in this section predates the scorer fix of 30 August 2026** and is one row
high: `grounds` matched `"5 bar"` inside `"5 bars"` until it guarded the trailing edge. Re-run, the
oracle reads 16/24. The passage-count columns are unaffected, so the comparisons below stand
([ADR 050](decisions/050-a-rule-obeyed-as-the-thing-it-forbids.md)).

**The composition was the story, not the model.** Six of the manual's nine are answered with the
bare value — "90 kilonewtons", "210 Nm", "70°C" — while the tenancy and support questions, which
were the whole of the old set, are where it fails. So 2/8 measured the two hardest documents and
read as a verdict on the model. The honest summary is that quality depends on how plainly the
document states the fact, and the corpus was sampled in a way that hid it.

**The answering passage was retrieved for all 24, and grounding still fell by six.** Every one of
those six had the answer in front of it. That is a distraction cost of a quarter of the set, and it
is the clearest number this harness has produced — but note the corpus is 25 chunks, so eight
passages is a third of it. `24/24` says the ranking is not adversarial, not that retrieval is solved.

**So the sweep was re-opened, and it says the opposite of what eight questions said.** At eight the
oracle and the eight-passage column were both 2/8, so there was no gap to spend passages on and
"the count is not the lever" was the honest reading of it. Six rows is a gap, and re-swept over 24:

| passages | grounded  | cited | answer retrieved |
| -------- | --------- | ----- | ---------------- |
| 1        | 14/24     | 1/24  | 19/24            |
| 2        | 15/24     | 2/24  | 22/24            |
| 3        | **15/24** | 0/24  | **24/24**        |
| 4        | 10/24     | 3/24  | 24/24            |
| 8        | 11/24     | 1/24  | 24/24            |
| oracle   | 17/24     | 1/24  | by construction  |

**Three passages is the best of the five, and the shipping eight is well past it.** At three the
answering chunk is retrieved every time _and_ grounding is 15/24 — four rows better than eight
gets, two below the ceiling of handing the answer over. The fourth passage costs five rows. So the
count is the lever after all, and the earlier finding was not wrong so much as unmeasurable at n=8.

**Both columns the two runs share came out identical** — oracle 17/24, eight passages 11/24 — which
is the reproducibility check that makes 15 against 11 a result rather than a coin. What is _not_
solid is exactly where the turn falls: 2 and 3 differ by nothing, and the drop of five rows from 3
to 4 is a sharper cliff than a smooth curve would give, so this model is very sensitive to what
else is in its context.

↳ **Re-measured under the distance floor, 30 August 2026, and it survives smaller.** Every number
in the table above was taken with the harness slicing the top eight _unfiltered_, while
`lib/local/retrieve.ts` drops anything past `maxDistanceFor("local")` **first**. Aligned, and asking
only the two counts in dispute:

| passages asked | actually given | grounded  | cited | answer retrieved |
| -------------- | -------------- | --------- | ----- | ---------------- |
| 3              | 2.8 avg        | **15/24** | 0/24  | 24/24            |
| 8              | 5.5 avg        | 13/24     | 2/24  | 24/24            |
| oracle         | —              | 16/24     | 1/24  | by construction  |

**Three still wins, by two rows rather than four.** The floor was already doing half the work the
proposal claimed credit for: asking for eight yields 5.5, not 8. So the honest version is that
_fewer passages help, and the product is closer to that regime than the unfiltered sweep implied_.

**And the alignment is what makes the Node harness usable at all.** At eight it now reports 13/24
grounded and 2/24 cited — the browser's figures exactly, where unfiltered it said 11/24. The
confound in ADR 033 is closed, so a candidate model can be scored in ten CPU minutes instead of a
GPU hour.

**It does not license changing `RETRIEVAL_LIMIT`, which is shared.** `lib/rag/retrieve.ts` and
`lib/local/retrieve.ts` read the same 8, and nothing here measures Gemini at three passages —
cutting cloud mode's context on evidence from a 0.5B model would be exactly the unfounded swap this
harness exists to prevent. The change worth making is a **local-only** limit, and it needs its own
ADR: the number that is good for a model that loses answers among distractors is not obviously good
for one that does not.

**The one citation is the founding defect, not a partial success.** Asked how long deposit
protection takes, it answered "registered with an approved protection scheme within **[1] weeks** of
receipt" — the marker standing where the number belongs, which is the 14 August transcript
("Employees receive [1] days") reproduced by a question written this month. So 1/24 is worse news
than 0/24 would have been, and it is the concrete case for
[ADR 038](decisions/038-a-citation-that-cannot-be-read-as-content.md) and for step 4 below.

**Grounded is still only a floor, and two rows show why.** "The pressure sensors can read up to 5
bars before stopping" scores grounded; 5 bar is the disagreement threshold between two sensors, not
a reading limit. And the deposit answer reaches "five weeks" correctly after explaining it as rent
"multiplied by the number of days available for registration". Both are right by substring and wrong
by meaning, which is what a substring check buys and the reason the entailment item is filed
separately.

**1. Score local answers before changing anything.** `eval/golden-set.ts` and
`scripts/eval-retrieval.mts` already measure recall and MRR over a fixture corpus, and every
judgement about answer quality so far — including every one in this file — is a transcript and
an impression. Extending the harness to run a question through `generateLocally` and check the
expected quote appears in the answer would turn "it feels worse" into a number. Without that,
swapping models is argument. [ADR 021](decisions/021-hybrid-retrieval-measured-and-not-shipped.md)
is the precedent: a measurement killed the obvious answer, and nothing else would have.

~~**2. Then try a newer small model.** The pin is 2024-vintage. A 2026 1B-class instruct model —
Qwen3-0.6B, Llama-3.2-1B, Phi-4-mini — plausibly beats it at a similar download.~~ **Done, and the
pin stands — [ADR 046](decisions/046-the-pin-survives-the-search.md), 30 August 2026.**
gemma-3-270m scores **0/24, including on the oracle**: it answers the system prompt rather than the
question, and its chat template was checked first so the zero is the model rather than our
plumbing. Qwen3-0.6B **could not be measured on this machine at all** — the CPU provider expands q4
to fp32 at load, ~2.4 GB for 0.6B parameters, and it died at ~4.3 GB three times including at int8.
That is a fact about the rig, not the model, and it bounds the search: anything past ~0.5B at q4
needs the browser harness taught to take a model. Llama-3.2-1B was not attempted for that reason.
Worth keeping: the **1.5B was already tried** and did not fix marker emission (ADR 033), so
parameters alone are not the lever.

**3. Cheap prompt experiments, once (1) can score them.** Two candidates. ~~`RETRIEVAL_LIMIT`
passages plus the rules plus an example is a lot of context for a 0.5B, and fewer passages may
read better than more.~~ **Shipped 30 August 2026 as
[ADR 047](decisions/047-fewer-passages-for-a-smaller-model.md): `LOCAL_RETRIEVAL_LIMIT = 3`,
local mode only.** Three grounds 15/24 where eight grounds 13/24, with the answering passage still
retrieved 24/24 — two rows, not the four the unfiltered sweep showed, because the floor was already
doing half the work. Gemini keeps eight, ~~unmeasured at three~~ measured there on 16 October 2026
and kept ([ADR 059](decisions/059-passages-per-answer-for-gemini.md)). And
~~`markerExample` demonstrates a sentence, not a quantity — "1 days" is exactly the failure a
numeric exemplar targets.~~ **Tried and rejected, 31 August 2026
([ADR 050](decisions/050-a-rule-obeyed-as-the-thing-it-forbids.md)).** A line naming where the
marker goes buys **one citation of 24** and moves grounding not at all — and the citations it
produces are the form the line forbids: "every [1] operating hours" for 2,000, "For storage over
three months, [1]" with the marker standing in for the answer. The model writes markers in place
of numbers while being told not to. Quoting a specimen in the line changes nothing measurable.

↳ **The prior question — whether asking at all costs answers — is measured and closed, 31 August
2026 ([ADR 049](decisions/049-what-asking-a-small-model-to-cite-costs.md)).** Dropping the three
citation rules and the worked example moves grounding from 15/24 to 16/24. The total understates
what happened: **five rows change, three gained and two lost**, so the instruction rearranges which
questions come out right rather than costing answers. The prompt stays shared, and
`--no-citations` / `--no-example` stay for whoever swaps the pin — the result is about a 0.5B, not
about small models.

**4. Constrained decoding, last.** Forcing `{ answer, citations }` would make the marker unable
to stand where a number belongs — the problem
[ADR 038](decisions/038-a-citation-that-cannot-be-read-as-content.md) could only mitigate. It is
also the most work for the least certainty: transformers.js has no real grammar support, so this
means post-parsing a shape the model was merely asked for.

**What none of this fixes.** A model that cites a real passage for a claim that passage does not
support still produces no signal — the marker resolves, the chip opens, the answer looks sourced.
That needs an entailment check, and it is a separate entry above.

## ~~CI never runs the real local model~~, 14 August 2026

Raised by a review of the local-mode slice, and it is the structural reason every defect in that
code had to be found by hand in a browser rather than by a red test. `e2e/local-chat.spec.ts`
sets `__citeseekLocalEmbedder = "fake"`, which swaps in `fakeGenerator`, so no job ever runs
`loadChatModel` or `generateLocally` **against the real library**. `lib/local/generate.test.ts`
runs both against a mock of it, which is a different thing: it proves what we send, not what
transformers.js does with it.

**Most of the gap is now closed without a model.** Device selection, the `progress_total`
filter, the message array being exactly `[system, user]`, the loop detector and the abort call
are all asserted against the arguments handed to `pipeline` (`lib/local/generate.test.ts`), and
`lib/local/transformers-contract.test.ts` pins the library behaviors that were established
by reading the bundle rather than by testing it.

**A third one joined them, 30 August 2026: `enable_thinking` reaches the chat template.** A
`PreTrainedTokenizer` can be built in memory from a vocabulary of one word and a two-branch
template, so `apply_chat_template` can be asserted against the real library with no download.
That pins the argument name, which every other test only checks against our own mock — rename
it upstream and this goes red instead of a reasoning model quietly spending its whole budget on
a `<think>` block. **Still unproven without a model:** that the pipeline spreads
`tokenizer_kwargs` into the arguments that method receives. Half the claim, and the half that
was cheap.

**What is left needs a model, and the real one will not fit.** 756 MB from Hugging Face per run,
plus WebGPU on a runner with no GPU — the CPU path was measured at over sixty seconds for a
single answer, against a fifteen-minute job. The E2E suite is also deliberately free of any
network dependency on a model provider, for the reason `playwright.config.ts` already gives
about rate limits.

**The tractable version is a tiny model, node-side.** Something in the low megabytes, loaded
through the same `loadChatModel` path, generating a few tokens of nonsense — enough to prove
that generation actually stops when the criteria are interrupted, that `progress_total` fires
during a real fetch, and that the options object is accepted end to end. The open question is
whether it is downloaded (network in CI, the thing that suite avoids) or vendored (a binary in
the repository, which `public/onnx` is deliberately not). That choice is the work; the test
around it is small.

↳ **Done 31 August 2026: downloaded, cached, and the network objection did not survive reading.**
`pnpm test:model` runs `onnx-community/tiny-random-LlamaForCausalLM-ONNX` at `q4f16` — 31 MB, cold
run 7.4 s — through the real `loadChatModel` and `generateLocally`, in its own vitest config and
its own workflow. Its own workflow rather than a job in `ci.yml`, because `paths` filters a trigger
and not a job: inside CI it would fetch 31 MB for every documentation branch.

**The rule that seemed to forbid it is about Gemini.** `playwright.config.ts` pins the fake
providers because "against a real model is a coin toss that spends quota". Neither reason reaches
here: greedy decoding on this stack is byte identical across full runs, and Hugging Face is a static
file host with no quota — already the one remote host the product's CSP allows
([ADR 032](decisions/032-the-only-remote-hosts-local-mode-needs.md)).

**Downloaded rather than vendored, on this repository's own precedent.** `public/onnx` is 74 MB that
is _generated and gitignored_, deliberately not committed; vendoring weights would contradict it,
while fetching into a cache extends it. `CITESEEK_MODEL_CACHE` already existed for the same purpose,
so the CI job points it at a workspace directory and `actions/cache` keeps it.

**It found something on its first run.** The abort test asserted an empty answer and got two
characters: `InterruptableStoppingCriteria` is consulted _after_ each token, so an interrupt before
the first still yields that one. Measured, one delta against eighty — the guarantee holds, the
assertion was wrong, and neither could have been learned from the mock.

## ~~Limits for the default plan, and the paywalls that would replace them~~, 16 August 2026

Raised as product thinking rather than a defect: cap the free tier now, so the paid tiers have
something to be an upgrade _from_. Recorded with the numbers proposed and the objections worth
answering before any of it is built.

**Proposed**: 100 MB of uploads in total, 3 documents at once, 3 conversations, 100 saved
messages per conversation, and a token ceiling.

**"100 MB of uploaded files" measures something this project does not keep.** Files are
discarded once extraction finishes ([ADR 009](decisions/009-store-extracted-text-not-files.md));
what is stored is the extracted text and a vector per chunk. `documents.sizeBytes` is retained,
so summing it is easy — but it is a poor proxy for what a document actually costs. A 100 MB PDF
of scanned pages yields almost no text and almost no chunks; 100 MB of Markdown yields an
enormous amount of both. A cap on uploaded bytes limits the wrong quantity and would let the
expensive case through while refusing the cheap one. **Chunks, or total extracted characters, is
the axis that tracks cost** — and it is the one a reader will not intuit, so whichever is chosen
has to be said plainly in the interface rather than left as a surprise.

**100 saved messages collides with a constant that already exists.** `MAX_MESSAGES = 100` in the
chat route caps how long a transcript may be _in a single request_ — a different axis, a
different reason (the limiter counts requests, so one enormous turn would slip a cap built for a
normal one). Two limits called 100 that mean different things is a support conversation waiting
to happen. Pick distinct numbers, or name them so the difference is visible.

**A "My Documents" page needs a reason beyond the cap.** `DocumentList` already renders inside
the workspace, and documents are workspace-scoped. A separate page earns its place only if that
changes — a view across workspaces, say. Otherwise, it is a second route rendering the same
component against the same data.

**Every cap belongs in the query layer, not the interface.** The same rule tenant isolation
follows: a limit enforced by hiding a button is not a limit, and an integration test should
prove each one refuses rather than that the button is missing.

**None of these belong in `lib/usage`, which holds no limit of this kind.** What is there counts
provider calls in a rolling minute and a rolling day — a flow limit, and one that heals itself as
the window slides, which is why "try again shortly" is a complete answer to it. Every cap proposed
here is a stock limit: three documents stays three documents until someone deletes one. It never
heals, so its message has to name what to delete, and a caller cannot retry its way out. Extending
`enforceUsageLimits` to carry both is the obvious move and the wrong one — it would put two
refusals with incompatible remedies behind one call.

**The paywall and the limit are the same check.** This is the part worth designing now even if
nothing is built: make the refusal carry a typed reason from the start. The precedent to copy is
`decideUsage`, which returns a discriminated union — `reason: "rate_limited"` with a retry delay,
or `reason: "capacity_reached"` with the `scope` that ran out — so the route renders a decision it
did not have to re-derive. Then "you have used
your 3 documents" and "upgrade for more" are two renderings of one server decision, and adding
tiers later is a copy change rather than a re-plumb. Getting this wrong means the paywall becomes
a second enforcement path, which is how one of them ends up wrong.

**A plain dialog is the first rendering, and it is not a lesser version of the paywall — it is
the test of it.** Say the limit was reached, what the limit is, and what to delete to continue.
If that dialog cannot be written clearly, the limit is wrong rather than the copy: a reader who
cannot tell which of their three documents to remove has been given a number, not a rule. It
also has to be reachable — a cap discovered only by pressing a disabled button is the same
mistake as an inert citation with nothing saying why.

**Done**, 17–19 August 2026, as ADR 039 and the four caps. Two of the proposed numbers did not
survive the objections recorded above: storage counts extracted characters rather than uploaded
megabytes, since the files are discarded, and the saved-message cap is 40 rather than 100, which
was unreachable — the client resends the whole transcript, so at 100 saved the next request is
101 and the transcript guard refuses it as a bad body before any cap can name itself.

## ~~Metadata the site has none of~~, 16 August 2026

Neither social embedding nor search indexing is configured anywhere: no `metadataBase`, no
`openGraph`, no `robots`, no sitemap. Every page sets a `title`; only the marketing pages add a
`description`; nothing else exists.

**Social cards need branding first, and `metadataBase` regardless.** Without it Next cannot turn a
relative image path into the absolute URL a crawler needs, so the card silently renders bare.
Next's `opengraph-image` file convention handles the rest. No CSP work is involved — the platforms
fetch server-side, so `img-src` never applies. This is blocked on the logo and hero work above,
because the card is the image.

**The interesting half of SEO is not the tags — it is deciding what should be indexed at all.**
`/demo` mints a guest session on every visit, so an indexed `/demo` means crawlers minting
sessions on a schedule. `/w/*` calls `notFound()` for anyone without the credential, so a crawler
already gets a real 404 there and has nothing to index. The marketing pages and `/local` are the ones worth indexing, and saying so needs a
`robots` policy rather than a meta tag on each page. Worth doing in the same pass as a sitemap,
since both answer the same question.

**Done**, 18 August 2026: `metadataBase`, `app/opengraph-image.png`, `app/robots.ts` and
`app/sitemap.ts`. Robots disallows the side-effect routes, `/api/` and `/account`; the sitemap
lists the five pages worth indexing.

## ~~The local upload control is a bare file input~~, 16 August 2026

`components/local/local-upload.tsx` renders `<input type="file">` behind a "Choose a file" button,
while the only other upload in the product uses `components/documents/upload-dropzone.tsx` — drag and
drop, a described drop target, the same validation copy.

So this is reuse rather than design: the component exists. What it needs is a way to hand back the
selected file instead of posting it to a route, which is the same seam the source panel needed for
its loader.

**This is not an accessibility fix.** The input is `sr-only` behind a real button and has carried
`aria-label="Add a document to local mode"` since the commit that introduced it, so it was never
a violation. Whoever picks this up should not expect axe to report one fewer finding — the gap is
drag and drop, the described drop target, and one validation copy instead of two.

**Done**, 18 August 2026. The seam is a `send` prop replacing the upload, not an `onFile`
callback: the dropzone owns `uploading | queued | rejected` and local mode owns
`parsing | embedding`, so two state machines meet at one function. The reuse also exposed a
false claim — the dropzone carried a notice about the paid Gemini tier, which on `/local`
contradicted that page saying nothing is uploaded. That copy now lives with the caller.

## ~~No E2E can reach a plan cap~~, 17 August 2026

The stock caps bite in exactly one place — a signed-in reader's own workspace — and the Playwright
suite never reaches one. There is no authenticated E2E at all: GitHub OAuth cannot be driven from a
browser test, so every spec runs as a guest against the demo, which `accessToWorkspace` makes
read-only and whose conversations are never stored (ADR 013). So the document and conversation caps
have integration tests and no journey test, deliberately.

Found by adding `PLAN_LIMITS=off` to `playwright.config.ts` on the assumption that the suite would
otherwise trip the caps, then checking: the only upload in the suite is `/local`, which is entirely
in-browser, and nothing presses "New conversation". The setting was removed rather than kept —
unreachable configuration whose comment states a false reason is worse than none, and it would have
masked a real breach the day an authenticated spec appeared. **The same mistake this project keeps
recording: a guard written from a plausible claim rather than a measurement.**

**The trigger to revisit**: the first authenticated E2E. That needs a seeded signed-in session
(a pre-inserted user plus a signed cookie from `global-setup`, sidestepping OAuth), which is worth
building for its own sake — the entire signed-in half of the product currently has no journey
coverage. When it exists, `PLAN_LIMITS=off` becomes necessary for the unrelated specs and a
cap-specific spec becomes possible; both should land together.

**Done**, 19 August 2026: `e2e/signed-in.ts` and `e2e/plan-caps.spec.ts`. Two claims above were
wrong, both from reasoning rather than looking.

_The cookie is not signed._ Sessions are database rows, so it carries the `session_token` primary
key and nothing else. Inserting the row and setting the cookie is the whole handshake; none of
Auth.js's signing had to be reproduced.

_`PLAN_LIMITS=off` was not needed._ That followed from assuming one shared account. The fixture
creates a user and a workspace per test instead, so every count starts at zero and no spec can
approach a cap it did not set up — which also keeps the cap spec able to test caps, something a
global `off` would have made impossible. Isolation removed the configuration rather than requiring
it. Verified both ways: the two specs pass with limits on and fail with `PLAN_LIMITS=off`.

## ~~A malformed chat id is a 500, not the documented fallback~~, 17 August 2026

`resolveChatForTurn` (`lib/chats/queries.ts:111`) carries the comment "a mismatch falls back to the
most recent rather than erroring — a stale id should not lose the reader's question." That holds for
a well-formed uuid naming a chat that does not exist. It does **not** hold for a string that is not
a uuid: the value goes straight into the `where` clause, Postgres raises `22P02 invalid input syntax
for type uuid`, and the query throws before the fallback is reached.

`chatId` is client-supplied. `app/api/w/[workspaceId]/chat/route.ts:184` accepts any string, so
`{"chatId": "garbage"}` produces an unhandled error where the design says it should produce an
answer. Reachable only by a signed-in reader, against their own request, so the severity is low —
but the failure mode is precisely the one the comment promises cannot happen.

**Found by a test that meant to prove the fallback and used a malformed id to do it.** The test
failed loudly rather than passing for the wrong reason, which is the good version of this mistake:
the same family as the `[data-message-bubble]` selector and the `sr-only` contrast check already in
`docs/code-review-notes.md`, where the input could not reach the branch under test.

**The fix, when it is picked up**: refuse a non-uuid `chatId` at the route boundary where the body
is already validated, rather than teaching the query helper to parse. `parseMessages` is the
precedent — shape belongs with the other request-shape checks, and the helper stays about ownership.
Not done here because it is unrelated to the milestone's caps.

**Done**, 19 August 2026, and it was **five paths, not one**. Probing the others before writing the
fix found the same `22P02` behind `/w/<not-a-uuid>`, `/w/<id>/c/<not-a-uuid>`, and both document
routes — three bare 500s and two error pages served under a 200. The entry described the one place
a test happened to reach.

The body field is refused at the route as prescribed, since silently falling back would write the
turn into a conversation the caller did not name. The **path** ids are not: an id that cannot parse
names nothing, which is what an unknown id already means, so `isUuid` guards the lookup helpers
(`findWorkspaceById`, `listChatMessages`, `findDocumentInWorkspace`, `deleteDocumentInWorkspace`,
`renameChat`, `deleteChat`) and every one of them now answers exactly as it does for a well-formed
id that is absent. Verified side by side against `00000000-…-000000000000`.

`countChatMessages` and `appendMessages` are deliberately unguarded: their id comes from
`resolveChatForTurn`, which returns a row, never a client string.

## ~~The chat route is never told which conversation is open~~, 17 August 2026

**Found by manual testing of the saved-message cap, and it is not a cap defect.** At the cap the
refusal fires correctly; then the reader starts another conversation, returns to the full one, and
the assistant answers there — while the turn is written somewhere else. It reads as "it responded
but nothing saved".

`components/chat/chat-panel.tsx:67` constructs `new DefaultChatTransport({ api })` and adds no
body, so `chatId` is never sent. `app/api/w/[workspaceId]/chat/route.ts` therefore always reads
`requestedChatId` as `null`, and `resolveChatForTurn` falls through to `getOrCreateChat` on every
turn — which returns the **most recently updated** chat, not the one on screen.

Consequences, in order of severity:

- **A turn can land in a conversation the reader is not looking at**, whenever the open one is not
  the most recent. The transcript on screen and the transcript in the database diverge silently.
- **The saved-message cap counts the wrong conversation** for the same reason. It is a real cap on
  a real chat, just not necessarily the open one — which is why it looked correct at exactly 60 and
  then appeared to stop working.
- `resolveChatForTurn`'s `requestedChatId` parameter has never been exercised by the application.
  Every test that covers it constructs the request by hand, which is why the suite is green.

**The fix** is `prepareSendMessagesRequest` on the transport, adding `{ chatId }` to the body, with
the transport memoized on `activeChatId` as well as `workspaceId`. The server side already handles
it: validation, ownership and the stale-id fallback are all in place and tested. Worth an E2E or
integration test that drives the client seam rather than the route alone — the gap here was
precisely that nothing connected the two.

## ~~"New conversation" reloads the whole page~~, 17 August 2026

`/c/new` is a form POST answering `303`, so every press is a full document navigation: the whole
workspace re-renders, documents are re-fetched, and the chat panel remounts. Correct, and
deliberate — a `GET` that creates a resource is what the prefetch incident taught, and the POST is
what fixed it (`lib/links.ts`). The cost was recorded as "no middle-click, no open-in-new-tab" and
the reload was not, which understates it.

**Done**, 20 August 2026. A Server Action replaces the route: still a POST, so the prefetch guard
holds, but `redirect()` inside one navigates client-side and the form still works without
JavaScript. Measured 1 document load before and 0 after. Nothing was traded back — the reload was
never part of the trade, only the shape of the tool it was implemented with.

**Options, none of which reintroduce the prefetch problem:**

- A Server Action invoked from a client component, then `router.push` to the new chat. Keeps the
  write off `GET`, and the navigation becomes a client-side transition.
- `fetch("/c/new", { method: "POST" })` and push the returned id, which needs the route to answer
  JSON to a fetch caller while keeping the redirect for a no-JavaScript form post.

The first is the smaller change and keeps one code path. Either way the no-JavaScript case must
keep working, since the form is what makes that true today.

## ~~Model weights cached inside `node_modules` break the build~~, 18 August 2026

`pnpm build` failed with a Turbopack panic — `reading file … Qwen2.5-0.5B-Instruct/onnx/model_q4f16.onnx`,
`Insufficient system resources exist to complete the requested service (os error 1450)`. It
succeeded on retry, which is the shape of the problem: intermittent, and nothing to do with the
change being built.

`@huggingface/transformers` defaults its cache to `.cache/` **inside its own package directory**, so
running the real local model in Node writes weights into `node_modules`. On this machine that is
**3.1 GB**, including a 1.7 GB file. Turbopack traces the dependency graph for the middleware
entrypoint and reads what it finds there, and Windows runs out of resources on files that size.

The tests that touch it (`lib/local/embedder.test.ts`, `generate.test.ts`,
`transformers-contract.test.ts`) mostly stub the library; whatever downloaded these did so in
August during Milestone 7's model comparison. CI never hits it — a fresh runner has no cache, which
is why this only ever appears locally.

**The fix is one setting**: point `env.cacheDir` at a path outside `node_modules` wherever the
library is configured for Node, so weights live beside the repository rather than inside its
dependency tree. Deleting the directory clears it today and it returns the next time a model is
pulled. Worth doing before anyone else clones this and runs the local model, since the symptom
names a file nobody chose to create and a build that failed for no visible reason.

**Done**, 18 August 2026: `lib/local/model-cache.ts` sends it to `~/.cache/citeseek-transformers`,
overridable with `CITESEEK_MODEL_CACHE`. Applied on both model-loading paths — the two places that
call `pipeline()` — because nothing else in Node pulls a model, and a helper nobody calls would not
survive the next reader. The library's own `cacheDir` is the runtime check: it is null wherever
there is no filesystem, so the browser never reaches `process`.

## ~~A sticky header can obscure a control, and axe no longer sees it~~, 18 August 2026

Making the header `sticky` turned four a11y scans red on `target-size` — "all touch targets must
be 24px large, or leave sufficient space" — against the workspace's "Sign in to upload" button. The
button is 34px tall and passes on its own. axe counts only the _unobscured_ area, and a sticky
header covers whatever scrolls beneath it.

The scans were reached by `toBeVisible()` on a citation chip, whose scroll-into-view lands wherever
the answer happened to finish streaming. So the same commit passed with two tests on one worker and
failed with the full suite on eight: the gate's result depended on stream timing, not on markup.
Those two scans now run from `scrollTo(0, 0)`.

**What that stops catching**: a control partially covered by the header at some scroll offset. It is
a real WCAG 2.5.8 concern and it is not specific to this app — any sticky header has it, at some
offset, for some control. `scroll-padding-top: 4.5rem` in `globals.css` handles the cases the
browser scrolls itself (anchors, focus); it does nothing for a synthetic scroll, and nothing for a
reader who simply stops mid-page.

**Worth doing if it is ever picked up**: a deliberate test that scrolls a known control into the
header band and asserts what remains reachable, rather than discovering it by accident. That is a
different test from "does this page pass axe", which is why folding it into the existing scans was
the wrong place for it.

**Done**, 19 August 2026: `e2e/focus-not-obscured.spec.ts`, and the measuring changed the target.

The first attempt tabbed through a page asserting focus never enters the band. It passed with
`scroll-padding-top` **deleted**, so it was testing Chromium rather than this app: forward tabbing
scrolls an element to the _bottom_ edge, and even `Shift+Tab` backwards landed controls at top 88
against a header ending at 67. A test that cannot fail is worse than the gap it claims to close.

What does fail is **fragment navigation**, which scrolls its target to the very top — and every page
has one: "Skip to main content" put `#main` at top 0 under a 67px header, so the affordance whose
only users are keyboard users dropped them behind the nav. The second test covers the in-product
case, the `#conversations-heading` anchor the cap refusal redirects to, asserted on a heading a
guest can reach. Both fail with the line removed and pass with it.

Still not covered, and now known to be unfixable in CSS: a reader who simply scrolls so a control
sits half under the header. No author rule reaches a manual scroll.

## ~~A full conversation looks writable until you send~~, 18 August 2026

Reading the copy at every cap turned this up. At 40 of 40 saved messages the composer is enabled,
the Send button is live, and nothing on the page says the conversation is finished. The refusal is
correct once it arrives — the route returns 409, no answer is streamed, and the notice reads "This
conversation has reached its limit of 40 saved messages. Start a new conversation to keep going —
this one stays where it is." But it arrives **after** the reader has written the question, and the
question stays on screen unsaved beside a composer that still invites another.

The other three caps do better. The conversations cap renders its notice above the list on load,
before "New conversation" is pressed. The documents cap refuses at the file row and names the
failed upload to delete.

The fix is the same shape as the conversations cap: the page already loads the message count for
this conversation, so the notice can render on arrival and the composer can be disabled with it.
Worth checking whether the composer should be disabled at all, or only labelled — a disabled
control with no explanation is worse than an enabled one that refuses clearly.

**Done**, 19 August 2026: `messageCap` is computed in `workspace-view.tsx` and threaded to
`ChatPanel`, which renders the notice **above** the composer it disables — so the reason is reached
before the dead control, which answers the question this entry left open.

No extra query: `toUIMessages` maps rows one to one, so the transcript the page already loads _is_
the count the cap uses. Nor does it go stale — `onTurnComplete` already calls `router.refresh()`
for a signed-in reader, so the turn that reaches the cap re-renders the server component and closes
the composer behind itself.

## ~~A missing workspace page is a soft 404~~, 19 August 2026

Found while checking that malformed ids behave like absent ones — they do, but the baseline itself
looks wrong. A GET to `/w/<well-formed-uuid-that-does-not-exist>` with a valid session returns
**200** with the streamed shell (`<title>Workspace · CiteSeek</title>`, no `h1`), not 404.

`workspace-view.tsx` carries the comment "`not-found.tsx` _with a 404 status_. Returning the body
directly gave the right words under a 200 — a soft 404 tells crawlers the URL is fine." So the
status was deliberately fixed once and is not what a plain request sees now. The likely cause is
that `notFound()` is reached during the streamed render, after headers have already gone.

Not chased here because it is unrelated to the ids, it predates that work, and it needs its own
measurement: whether a browser navigation and an RSC request differ, and whether `generateMetadata`
can decide early enough to set the status. **Check before trusting the comment** — either the
comment is stale or the behavior regressed, and both are worth knowing.

**Fixed, 24 August 2026.** The comment was stale: a plain GET answered 200. The cause is
`loading.tsx`, whose Suspense boundary wraps the whole segment _including its own layouts_ — the
shell flushes when that boundary is reached, and a status cannot be set after the first byte. So
`requireWorkspace` in `(workspace)/layout.tsx` was always too late, however early it looked in the
file.

The fix is a layout one segment up, `w/[workspaceId]/layout.tsx`, that renders `children` and
nothing else. It runs above the boundary, so the `notFound()` lands before the response opens.
Moving `loading.tsx` below it was tried and is **not** needed — the guard alone flips 200 to 404,
verified by removing it and watching the test go red.

The status now has a test of its own. Every existing assertion checked the words, which a soft 404
satisfies completely.

## ~~The README screenshots predate the branding~~, 19 August 2026

`docs/images/*.png` were taken on 10 August. Since then the header gained the mark and became
sticky and translucent, so every thumbnail shows a header the live site no longer has — and the
screenshots are the first thing a reader looks at.

`pnpm demo:shots` regenerates them, but it defaults to `https://citeseek.app` and Milestone 7.5 is
not deployed yet, so running it today would recapture the old header faithfully. Pointing
`SHOTS_BASE_URL` at localhost is worse rather than better: the script needs the real providers,
because the fake embedder retrieves the wrong passage and the picture is _of_ a citation.

**Do it right after the v1.3.0 deploy**, against production, which is what the script is built for.

**Done, 20 August 2026** — `3c3e172`, regenerated against production after the v1.3.0 deploy.

↳ **Stale again at v1.4.0, for a different reason.** The composer changed shape in this release
— one row, send inside the field — and every icon button became a square box, neither of which
existed when these were taken. `answer.png` and `source.png` both show the composer.

↳ **Re-shot, 25 August 2026** — `42fba29`, once v1.4.0 was deployed. The viewport went from 900 to
960 in the same commit: at 900 the composer was cut in half, survivable while it was an empty box
and not once the send button moved inside it.

## ~~The storage ceiling cannot be reached by one document~~, 20 August 2026

Found while testing the caps on the live URL. The plan allows 500,000 extracted characters, but
`MAX_CHUNKS_PER_DOCUMENT` is 600 and the measured density is ~455 characters per chunk — so a
single document tops out around **273,000 characters**. A 300,000-character upload never reaches
the storage check; it fails at chunking with "This document produces 659 passages, above the limit
of 600. Split it into smaller documents." (That message said "chunks" until `808f20a`, which is
itself part of this entry's story — see below.)

Nothing is wrong here, and the chunk message gives advice that works: two 250,000-character files
ingest and land exactly on the ceiling. But "500,000 characters of storage" reads as something one
document could use, and it is not — the two limits are set independently and their interaction is
written down nowhere.

Worth deciding rather than leaving implicit: either say the per-document ceiling beside the plan
limit on the usage page, or raise `MAX_CHUNKS_PER_DOCUMENT` so one document can in principle fill
the plan. The first is a copy change; the second is a cost decision, since the constant is one
embedding call per chunk and exists to bound exactly that.

**Said rather than raised, 24 August 2026.** The usage page's storage bar now carries "One document
holds about 273k of this — a larger file has to be split." Raising the chunk limit buys a rarer
document at the cost of the one thing that bounds embedding spend per upload, which is the wrong
trade for a limit two files already work around. `MAX_CHARS_PER_DOCUMENT` derives the figure from
the chunk limit, so the copy follows the constant instead of repeating a number from this entry.

## ~~A navigation test that only fails in the full suite~~, 20 August 2026

`e2e/navigation.spec.ts` — "stays down for a navigation that resolves quickly" — failed twice on
19 and 20 August, both times in a full `pnpm test:e2e` run and never in isolation. It passes 3/3
and 4/4 when run alone, on a clean tree and on a working one, so the trigger is contention across
the eight parallel workers rather than anything in the diff that happened to be open. The
assertion is `expect(received).toBe(false)` receiving `true`, which reads as an indicator staying
visible past the point the test expects it gone.

**Both traces were discarded rather than read.** `trace: "retain-on-failure"` is configured
locally, so `test-results/` held exactly what this needs — and it was deleted while tidying before
staging, twice. That is the specific mistake this file already records under the E2E flake entry:
capture the trace first, then re-run. Nothing here should be guessed at until one is kept.

**Third sighting, 20 August 2026, and this time the trace was read.** It is not random. The
navigation took **848 ms** — `expect(page).toHaveURL(/\/privacy$/)` in the trace — while the bar
is suppressed for only the first **200 ms** (`APPEAR_AFTER_MS`). So the bar appeared and `__sawBar` reported
it correctly. The test asserts that `/about` → `/privacy` _completes inside 200 ms_, which is a
property of the machine rather than of the code, and eight parallel workers on one laptop do not
honor it.

**The fix is to assert the behavior instead of the speed**: after the click, wait out the
suppression window and check no bar appeared _within it_, however long the navigation then takes.
That keeps what ADR 024 actually promises and drops the part that only holds on an idle machine.
What it stops covering is the original intent — that a genuinely fast navigation shows no bar at
all — which cannot be tested where the navigation's speed is not controlled.

**Done**, 20 August 2026, by moving the threshold to a unit test rather than rewriting the
journey one. `components/navigation-progress.test.tsx` holds a controllable clock, so it asserts
the shipped `APPEAR_AFTER_MS` instead of hoping a real page renders inside it. The two end-to-end
tests that remain cover what only end-to-end can: that a real prefetch does not raise the bar, and
that a genuinely slow navigation raises and clears it.

## ~~Switching conversations rebuilds the workspace shell~~, 20 August 2026

The document reload is gone — a Server Action navigates client-side now — but the React tree below
`main` is still torn down and rebuilt on every conversation change. Measured by tagging live DOM
nodes and reading them back after the navigation: `header` is **the same node**, while `main`, the
documents section and the conversations section are all **rebuilt**. Click to a usable tree takes a
median of **410 ms** across five runs (143, 394, 410, 892, 906).

The cause is the route shape rather than anything anyone chose. `/w/[workspaceId]/page.tsx` and
`/w/[workspaceId]/c/[chatId]/page.tsx` are sibling segments that each render `WorkspaceView`
independently, and there is no `layout.tsx` between them — so React unmounts one page and mounts
the other. The header survives for exactly the reason the rest does not: it lives in a layout.

**The fix is a layout, and it collides with a deliberate coupling.** Moving the shell into
`app/(app)/w/[workspaceId]/layout.tsx` would preserve documents and conversations across the
navigation, leaving only the chat per-route. But `workspace-view.tsx` renders documents and chat as
one client unit on purpose: `hasReadyDocuments` has to track uploads as they finish, and a value
computed in the layout would be frozen. Splitting them needs the shared document state to move into
a client context provider in the layout, which the page then consumes.

Not a patch-release change. Worth doing before the composer work, since both touch the same surface.

**Done**, 21 August 2026 — [ADR 041](decisions/041-the-workspace-shell-is-a-layout.md). A route
group, `(workspace)`, rather than the bare segment: a layout at `[workspaceId]` would have wrapped
the usage dashboard in the document list and a chat panel, which this entry did not anticipate.

**The 410 ms above is wrong, and wrong in an instructive way.** Its five samples mix two
populations — the first switch of a session and every switch after it — so the median sat between
them and described neither. Separated, on the same machine and database:

|        | first switch          | steady-state median |
| ------ | --------------------- | ------------------- |
| before | 396, 894, 898, 902 ms | 67, 68, 70, 71 ms   |
| after  | 98, 102, 119, 120 ms  | 83, 85, 85, 86 ms   |

So the remount was never expensive once Next had the route payload cached; the **first** switch
was, and that one happens in every session. The steady state is **~16 ms worse**, consistently, and
why is unmeasured — the shell now re-renders where it used to be discarded, but naming that as the
cause without instrumenting it is the error this file keeps recording.

**On the steady-state number alone this change would not pay for itself.** What justifies it is
state: the document list keeps polling across a conversation change, the source panel stays open,
and scroll position survives. Speed was the wrong argument for the right change.

## ~~The composer: one row, and the send control inside it~~, 20 August 2026

Raised as a change request during the 1.3.1 testing pass, and deferred only because that release
was already cut. **A patch, not a minor**, by the policy the README already states — a minor bump per
milestone, a patch for work that is not one. This is not a milestone, and nothing new works
afterward that did not before. `v1.1.1` is the precedent, and it carried accessibility work. One component, shared by the workspace, the
demo and local mode: `components/chat/composer.tsx`.

**Two changes.** The textarea opens at `rows={2}` and should open at one, growing from there — the
autogrow and its `max-h-40` ceiling already exist, so this is the starting height only. And the
send control, currently a `<Button>` beside the field carrying `lucide-send` plus the word "Send",
should sit **inside** the field: bottom-right while the question is multi-line, right-hand side
while it is one. Icon only, no label.

**Three constraints, all of them from work already done here.**

- **The icon needs an accessible name.** Dropping the visible "Send" makes `aria-label` the only
  name the control has, and the Stop button that replaces it while streaming has the same problem.
- **WCAG 2.5.8 target size.** A small icon button in a corner is the shape that fails it, and the
  sticky header already cost four `target-size` failures once. `lucide-arrow-up` in a filled circle
  is both the common pattern and an easier target than a bare paper plane.
- **Focus order.** Inside the field means it sits between the textarea and whatever follows in the
  DOM; the keyboard path has to stay Tab-reachable and obvious, since Enter-to-send already exists
  and the button is the discoverable alternative to it.

**Sequence it after the workspace-shell layout work**, not before. Both touch this surface, and
doing the composer first means doing it twice.

**Done**, 21 August 2026. Measured on the demo: the field opens at **28px** where two rows was
about 48, and grows to 68 at three. The control is `size="icon"` — **32×32**, square, above WCAG
2.5.8's floor — beside a one-line question and bottom-aligned under a grown one.

**The fourth constraint was not in this entry.** Send and Stop were two `<Button>`s chosen by a
branch, so opening a stream unmounted whichever one had focus and dropped it to the body. They are
now **one** element whose type, label, handler and icon swap, which keeps the node — and the focus
— across the change. A test forces a remount with a `key` and goes red, so the property cannot be
lost silently.

`lucide-arrow-up` in a filled circle rather than a paper plane, as the entry predicted: a bigger
target and the more common pattern. `aria-label` is the only name either state has now, and axe
over the form is clean.

↳ **The circle is square, 9 September 2026.** Corners only — nothing the paragraph above argued for
is lost. The control is still `size="icon"`, still 32×32, and the E2E still asserts `width ===
height` and a floor of 24px, so WCAG 2.5.8 is untouched; squaring a 32px box slightly _increases_
the area inside it. What changed is the surround. The circle was chosen when the button sat beside
a field with its own edge; it now sits inside a `rounded-md` box, where a full circle reads as
borrowed from somewhere else. `rounded-md` and not the Button base's `rounded-lg`, which would be
rounder than the container.

## ~~A signed-in reader can start conversations in the read-only demo~~, 20 August 2026

Found in review of 1.3.1, and **not a regression** — the route this replaced behaved identically,
which is why it is recorded rather than fixed in a patch.

`accessToWorkspace` returns `"read"` on the demo for every identified actor, including signed-in
users. `createConversation` authorizes with `"read"` and only special-cases a guest, so a signed-in
reader passes. `workspace-view.tsx` gates the Conversations section on `signedIn` alone rather than
`signedIn && !isDemo`, so the button renders on a workspace badged "Read-only demo".

Bounded, not harmless. `createChatUnless` counts `workspaceId` **and** `userId`, so the cap is per
reader and one person cannot exhaust the demo for everyone. What lands is rows in the demo
workspace that nobody expects to be writable, and a badge that reads as a promise the code does not
keep.

Two candidate fixes, and they answer different questions. Gating the section on `!isDemo` hides a
control that would work — the honest version if conversations in the demo are simply unwanted.
Authorizing with `"write"` refuses it at the boundary, which is where the badge's claim actually
belongs, and would need checking against the guest path that currently relies on `"read"`.

**Done**, 21 August 2026 — [ADR 040](decisions/040-read-is-the-right-to-ask.md), and both fixes in
that order: the boundary first, the interface second.

**This entry described the smaller half.** The button was not the leak. The chat route authorizes
`"read"` — correctly, since answering is a read a guest must be able to do — and then persisted on
`actorType === "user"`, where `resolveChatForTurn` falls back to `getOrCreateChat`. So a signed-in
visitor asking the demo **any question at all** created a conversation and stored both messages.
Hiding the button would have fixed nothing and closed the entry.

The rule that replaced both checks is one sentence: `"read"` is the right to ask, `"write"` is the
right to leave something behind. `canWrite` became a type guard on the way, which let two write
paths delete their guest branches rather than assert the same fact locally.

The guest path the entry said to check turned out to need no check and no branch: a guest cannot
reach `"write"` on any workspace, so the chats route's 403 was unreachable and is gone.

Not done here: rows that predate the rule still sit in the demo, unlisted and unreachable. The ADR
carries the query to count them before anyone decides whether to delete them.

## ~~The signed-in E2E specs cannot run locally~~, 21 August 2026

Found while adding one. `e2e/signed-in.ts` opens its own database connection from
`process.env.DATABASE_URL`, and **nothing in the harness puts it there**: `playwright.config.ts`
loads no env file, and neither does `e2e/global-setup.ts`. The `env` block in `webServer` reaches
only the server Playwright spawns, not the test runner.

So `pnpm test:e2e e2e/plan-caps.spec.ts` fails on `develop` with
`password authentication failed for user "patra"` — postgres falling back to the OS user because
the URL is absent. It reproduces without any of this milestone's changes. These specs have only
ever run in CI, which exports the variable.

Exporting it by hand works, and the guard earns its keep on the way: `.env.local` points at Neon,
and `assertDisposableDatabase` refuses it rather than letting a browser test insert users into a
real database. `.env.test.local` is the one that works, and an exported variable beats Next's env
files, so runner and server then agree on which database they are looking at.

**Two candidate fixes.** `playwright.config.ts` could call `loadLocalEnv(".env.test.local")` the
way `vitest.integration.config.ts` does — one line, and the two harnesses would then agree. Or
`signed-in.ts` could fail with a sentence naming the missing variable rather than letting postgres
guess a username. The second is the more general fix and does not preclude the first: a fixture
that silently connects somewhere unintended is a category of confusion, not one bug.

**Done, both of them, 28 August 2026.** `playwright.config.ts` loads `.env.test.local` then
`.env.local` in that order — `loadEnvFile` never overwrites, so the disposable URL wins over the one
pointing at Neon — and `signed-in.ts` refuses to start without `DATABASE_URL` rather than letting
postgres guess a username. The whole suite now runs from a shell with nothing exported: 150 passed.

The fix exposed a second thing it had been hiding. With the server inheriting `.env.local` it also
inherited a real `GOOGLE_GENERATIVE_AI_API_KEY`, and an unset provider means the real one — so a
local run would have spent quota on a suite that asserts "the answer cites [1]", which against a
real model is a coin toss. `EMBEDDINGS_PROVIDER` and `CHAT_PROVIDER` are pinned to `fake` in
`webServer.env` beside `USAGE_LIMITS`, which is what CI has always done and had never needed saying
locally, because locally it never ran.

## Roving tabindex over the transcript — considered and rejected, 21 August 2026

Raised while adding a delete control to each question in Milestone 8: one control per exchange adds
a tab stop per exchange, between the transcript and the composer. Recorded so it is not re-raised as
new.

**It is the wrong pattern here.** Roving tabindex belongs to composite widgets — toolbars,
listboxes, grids, menus — where the container owns arrow-key movement between its items. A chat
transcript is content with embedded interactive elements, and the citation chip is the whole point
of the product.

**It would not help the readers it looks like it helps.** Screen readers in browse mode intercept
arrow keys for reading and never pass them to the page, so the handler would be inert for exactly
those users. It buys arrow navigation for sighted keyboard users only.

**It would not fix the stated problem.** Citation chips are already the majority of the tab stops:
a 20-exchange conversation carries roughly 60 of them before any delete control exists, so 20 more
is a 33% increase rather than a new category.

**What shipped instead**: a "Skip to the question box" link at the top of the transcript, matching
`app/layout.tsx`'s existing skip link — whose own comment already named this surface, saying "the
chat surface will be a long, streaming region, so a keyboard user must be able to jump past the
nav."

**Revisit if** the transcript ever becomes a genuine widget — a selection mode, or bulk actions
across exchanges — where a container owning arrow keys would stop competing with reading.

## ~~The rewrite asks for a query and gets keyword salad~~, 24 August 2026

The follow-up rewrite ([ADR 044](decisions/044-rewriting-a-follow-up-only-after-it-fails.md)) works, and
what it produces against the real model is `"why expenses policy"` and
`"how much expenses policy peripherals"` — search-engine queries, not questions. The prompt asks for
"a standalone search query", so this is what was requested.

Two reasons it is worth changing anyway.

**The measured ceiling does not describe it.** `FOLLOW_UP_SET`'s standalone column is fluent
questions — "Why are Severity 3 resolution times not contractual?" — and that is where the 1.00 came
from. A keyword bag and a question do not embed to the same vector, so the number in `eval/report.md`
is not evidence about what ships. Recall the harness measures and recall the product gets are
currently two different things.

**It is also the string the reader sees**, under "Searched for:". A question reads as a rephrasing;
three nouns read as the machine talking to itself.

The change is one line of prompt. What makes it worth doing properly is that the harness can score
it: rewrite each follow-up through the model, retrieve with the result, and report recall@3 beside
the "as asked" and "standalone" columns. That turns 0.70 → 1.00 from a ceiling into a measured
distance actually traveled, and makes the prompt tunable against evidence rather than taste. Costs
one paid run per attempt, which is the reason it is filed rather than done inline.

**Done, 28 August 2026, and the number was worth having.** `eval/report.md` now carries a third
column. Two paid runs against `gemini-embedding-001` and the real chat model, identical in every
other respect — the golden-set tables are byte-identical between them, so the follow-up section is
the only thing that moved.

| prompt asks for             | as asked | rewritten | standalone |
| --------------------------- | -------- | --------- | ---------- |
| "a standalone search query" | 0.70     | 0.90      | 1.00       |
| "a standalone question"     | 0.70     | **1.00**  | 1.00       |

So the ceiling is reached rather than approached, and the entry's guess about magnitude was low: the
old prompt was not merely inelegant, it lost a tenth of the recall the idea is worth. It also had one
row going backwards — "how much is it?" retrieved at 1.00 as typed and 0.00 after rewriting to "how
much can be deducted from the deposit at the end". The question form asks "how much is the deposit?"
and scores 1.00.

Two rows now decline rather than rewrite — `acceptRewrite` rejects a rewrite that gained nothing —
where before they produced "deposit cat" and "who handles an escalated ticket". Both retrieve at
1.00 as typed, so nothing is lost, and a decline is the honest outcome where the previous answer was
a keyword bag that happened to land.

The per-row rewrite text is an example rather than a fixture, because the provider does not repeat
itself — filed separately below. The mean was 1.00 on both runs of this prompt.

**What this still does not measure.** The golden set holds only the reader's prior turns, and
production also has the assistant's answers in the history — so the model here has _less_ to recover
a subject from than it will in the product. The number is a floor on the shipped behavior rather
than a description of it.

**And it says nothing about how often the rewrite runs.** The route calls it only when retrieval
returned nothing past the 0.40 floor, and `eval/distances.json` puts one of these ten above that
floor. The harness rewrites all ten, which is what tuning a prompt needs and is not a claim about
recall in the product. The report says so now; the first version of this entry did not, and read as
though the shipped path lifts recall to 1.00 across the set.

## A question form inherits the reader's premise, 28 August 2026

Found reviewing the change above. `"Are resolution times guaranteed for a Severity 3 defect?"` then
`"why?"` rewrites to **"Why are resolution times guaranteed for a Severity 3 defect?"** — and
`eval/fixtures/meridian-support-policy.md` says resolution targets are deliberately _not_ contractual
for Severity 3 and 4. That string is shown to the reader under "Searched for".

**Not a hallucination, and the distinction matters.** Every word is the reader's own, and the
presupposition is theirs: someone who asks "why?" after "are they guaranteed?" has assumed a yes.
The model could only decline the premise by knowing an answer it has not retrieved — and the only
reason it is rewriting at all is that retrieval failed. The hand-written standalone in the golden set
(`"Why are Severity 3 resolution times not contractual?"`) encodes knowledge of the corpus that no
rewrite can have.

A prompt line forbidding it — "Never assume the answer to a question the conversation only asked" —
was written and run against the set. It did not touch the row it was for, and moved one it was not:
`"and outside them?"` gained "on a Standard plan". Removed rather than kept, because an instruction
whose only measured effect is somewhere else is a claim the next reader will believe. Worth knowing
that the eval is sensitive enough to show that at all.

What would actually address it is not a prompt. Either the rendering stops presenting the rewrite as
a question at all ("Searched for: resolution times, Severity 3, guaranteed" — which is the keyword
form this entry just measured as worse for retrieval), or the refusal copy names the premise it could
not confirm. The second is the interesting one and is a copy change, not a model change.

Low priority: the answer itself is unaffected — no answer is generated on this branch at all
([ADR 011](decisions/011-retrieval-and-citation-strategy.md)), so there is no prose carrying the
premise and nothing for a citation to attach to. What is at stake is one line of displayed text.

## ~~The workspace route scores CLS 0.324 while it loads~~, 25 August 2026

Found re-measuring for v1.4.0. Lighthouse reports **CLS 0.324** on `/w/[id]`, and it is the largest
single deduction in the performance score. The v1.3.1 release measures 0.329, so this predates the
milestone and neither caused nor fixed it.

It is stable where the CPU-bound metrics are not: total blocking time ranged 80–870 ms across six
local runs while CLS did not move at all. That is the evidence it is a property of the page rather
than of the machine — not that CLS is immune to load, which it is not, since shift depends on when
hydration and font swaps land.

**It is not perfectly reproducible, though.** Three runs against production gave 0, 0.324, 0.324 —
so the shift can be missed entirely, presumably when content arrives before the first paint. Six
local runs gave 0.324 every time. Whatever the fix turns out to be, a single run cannot demonstrate
it worked.

**The price, at v1.4.0 deployed.** Layout shift scores 35 of 100 and carries a quarter of the
performance weight, so it costs roughly **16 points** on its own. Every other metric is 88 or
better — total blocking time, where script weight lands, is 99. This one entry is what stands
between the workspace route and the project's own Lighthouse bar of 95.

**One element accounts for all of it.** Lighthouse's `layout-shift-elements` audit reports a single
entry scoring **0.3235** of the 0.324: `<footer class="border-border/60 mt-auto border-t">`. Nothing
else on the page shifts measurably, so the document list, the conversation list and the composer are
all in the clear.

`mt-auto` positions the footer wherever the content ends, so it moves when `loading.tsx` hands over
and the content turns out taller than the skeleton. The skeleton's comment says it "reserves the
real layout"; against the footer it does not. So the fix is a measurement first — compare the
skeleton's height to the loaded page's and close the gap — rather than anything in the footer's own
CSS.

Worth doing: 0.324 is well past the 0.1 "good" threshold, and it is the first thing a reader sees.

**Fixed on the guest route, 25 August 2026.** The skeleton now reserves a conversation-shaped block
as well as the documents one. Three local runs before and after: CLS 0.324 every time, then 0 every
time, with the performance median moving 72 → 88. Lighthouse stops emitting
`layout-shift-elements` entirely, which it only does when nothing shifts.

**Signed in does not shift, which was worth checking rather than assuming.** `workspace-shell.tsx`
renders the Conversations section only when `signedIn && canWrite`, so a writable workspace has a
fourth block the skeleton has no stand-in for — a review of this release expected it to shift for
that reason. Measured with a session cookie against a local production build, three runs each on a
workspace with a document and a conversation and on an empty one: **CLS 0 every time, no element
reported**.

The reason inverts the intuition. The guest page is the _shortest_ — a read-only card, no dropzone,
no conversations — so its footer is inside the viewport at first paint and has somewhere to move
to. Every signed-in variant is taller, so the footer starts below the fold and shifting it moves
nothing a reader can see. A skeleton mismatched to the content is only a defect where the page is
short enough for the mismatch to show.

**No CI guard, deliberately.** An E2E collecting `layout-shift` entries passed with the fix removed:
locally the Suspense boundary resolves before first paint, so `loading.tsx` never renders and there
is nothing to shift. CDP throttling did not change that — a localhost document request stays fast.
The test was deleted rather than kept green, and the guard is a Lighthouse run against a deployed
build. Worth re-measuring on production after the next release, since local and deployed disagreed
on this metric before.

## ~~Largest contentful paint moved 0.4s and nothing else did~~, 25 August 2026

Same re-measurement. On the workspace route, LCP went **3.2s → 3.6s** between v1.3.1 and v1.4.0,
while first contentful paint (0.8s) and speed index (~1.1s) were unchanged, and the client
bundle is flat at 980 KB raw / 254 KB brotli.

**No cause identified**, and two candidates are ruled out. Unchanged FCP rules out the guard layout
added for the soft 404: it runs above `loading.tsx`, so if it delayed anything it would delay the
first paint. And the layout's own data is unchanged _on the measured route_ — the run is a guest on
`/w/[id]`, where v1.3.1's `workspace-view.tsx` already awaited `listDocuments` and put `listChats`
behind `signedIn`, exactly as v1.4.0 puts it behind `writable && userId`. A guest calls neither
version of it. Identical database work, under the same `loading.tsx` boundary.

So what moved is when the largest element finishes, for a reason not yet found. The first version of
this entry blamed the layout's data and was wrong — worth recording, because a wrong cause sends the
follow-up run to measure the thing that did not change.

Three runs per build, one machine, one Chrome. 0.4s is small enough to want a fourth and fifth run
before anyone acts on it, and the numbers are recorded here so that run has something to compare to.

↳ **The runs were taken, 31 August 2026, at v1.4.4 — and the element has a name now.** Six runs
across two invocations, one local production build: performance 88 every time, LCP **3.7s**, first
paint 0.9s, speed index 1.2s. The regression is reproducible, not noise, and it did not recover on
its own across four releases.

**Eighty-eight percent of it is render delay.** Lighthouse's own phase breakdown: TTFB 453 ms, load
delay 0, load time 0, **render delay 3,253 ms**. Nothing is waiting on the network — the element is
in the document and is not painted.

**The element is the chat panel's empty state**, `<p class="mt-1 text-sm">` in
`components/chat/message-list.tsx`: "Answers cite the passages they come from, so you can check
them." That is inside a client component, so the largest text on the route cannot paint until
hydration runs. It also explains the shape the entry found puzzling — first paint and speed index
never moved because the server-rendered shell was never the slow part.

**The one opportunity of any size is `unused-javascript`, ~690 ms.** `server-response-time` is
295 ms, consistent with the TTFB above.

**What the entry ruled out was ruled out correctly, and for the wrong reason.** Both candidates were
server-side, and the delay is not. Anything that changes how much JavaScript this route hydrates is
a candidate; anything that changes server work is not.

↳ **Lighthouse and a real browser disagree, which is worth knowing before anyone optimizes.** Driving
the same URL through Playwright with _applied_ throttling — 4× CPU, 150 ms latency, 1.6 Mbps — gives
LCP **1.3s**, and names a different element: the `<h1>`. Lighthouse 12 simulates rather than applies,
so 3.7s is a projection from its model of the main thread. Both numbers are real measurements of
different things, and the recorded 3.2 → 3.6 → 3.7 movement lives in the simulated one.

↳ **And the deployed number never moved, which closes this.** Three runs against `citeseek.app`, same
day and same Lighthouse version: **performance 95, LCP 2.8s**, first paint 0.9s, speed index 1.2s.
The v1.4.2 release notes record the deployed route at **2.7s** — the same figure inside run-to-run
noise, four releases earlier.

So the regression is on a local production build and not in front of anyone. `pnpm build && pnpm
start` on this machine scores 88 where Vercel scores 95, and the gap is the machine: no CDN, a cold
Node server, and Chrome sharing a laptop with the build that produced it.

**Nothing to fix, and that is the finding.** Optimizing the hydration path would move a number no
reader has. What the diagnosis is still worth is the next regression: the LCP element on this route
is chat empty-state copy inside a client component, so it is hydration-bound by construction, and
anything that grows the client bundle lands here first. Re-measure **deployed** before believing a
local number — this entry stayed open four releases because the first measurement was taken where
the problem was not.

## The CSP issue in Chrome's panel is Zod asking permission, 25 August 2026

Found chasing best practices 96 on the deployed workspace route. Lighthouse reports one
`inspector-issues` entry of type "Content security policy" with no URL, so nothing appears as a
blocked request. The DevTools `Audits` domain names it exactly:

```
ContentSecurityPolicyIssue  violatedDirective: script-src  isReportOnly: false
                            contentSecurityPolicyViolationType: kEvalViolation
```

It is Zod's `allowsEval` in `v4/core/util.js` — a `cached()` probe reading `new F("")` in source,
which Terser rewrites to `Function(""),!0` in the bundle. Zod compiles validators with the
`Function` constructor where it can and interprets them where it cannot. The production policy
carries no `'unsafe-eval'`, so the probe throws, the `catch` runs, and Zod takes the interpreted
path — the only path that policy permits anyway. Nothing the app wanted is blocked.

**Only `zod@4.4.3` reaches a browser.** `zod@3.25.76` is also in the tree, pulled by
`@modelcontextprotocol/sdk` for the `shadcn` CLI devDependency; the AI SDK graph is entirely 4.4.3
and the built client chunk holds one copy. That matters to anyone acting on this: only 4.4.3's
`allowsEval` honours `globalConfig.jitless`.

**It reproduces against a production build only.** `lib/security/content-security-policy.ts`
appends `'unsafe-eval'` outside production, so under `pnpm dev` the probe succeeds, the JIT path is
taken and nothing is logged. Lighthouse and Playwright both see it because both run `pnpm start`.

**It also fires `securitypolicyviolation`.** Zod's own comment beside the probe says so — "strict
CSPs report the caught `new Function` as a `securitypolicyviolation` even though the throw is
swallowed." So the cost is not only a dead entry in the Issues panel: add a `report-to` endpoint or
a violation listener and this reports on every workspace page load, drowning whatever the endpoint
was added to catch.

**Not fixed, and not a one-liner.** `z.config({ jitless: true })` skips the probe, but `zod` is not
a direct dependency and no app file imports it — so it first needs adding at a version that
resolves to the _same_ 4.4.3 instance the AI SDK uses. Then `allowsEval` is a `cached()` value read
inside the `$ZodObject` constructor, so the config call has to execute before the first
`z.object(...)` in any AI SDK module evaluates. That is an import-ordering constraint. Worth doing
the day a violation endpoint goes in, and worth knowing beforehand that it is an afternoon rather
than a line.

**A CSP error naming `content.js` is not this, and not ours.** `content.js` is the conventional
filename for a browser extension's content script; `citeseek.app/content.js` is a 404 and the
workspace HTML never references it. An MV3 content script runs in an isolated world and is not
itself subject to the page's policy — what our CSP blocks is a script such an extension injects
into the main world, which is why the message quotes our policy. It appears only in a browser with
that extension installed, which is why Lighthouse and a clean Playwright run see the Zod probe and
not this one.

## The landing page shifted once, 0.316, 26 August 2026

Seen on a single `pnpm perf:lighthouse landing` run against production at v1.4.1: cumulative layout
shift **0.316**, scoring 37. Three runs immediately after gave 0 and a performance score of 98, and
every earlier measurement of that page gave 0 too.

So it is intermittent, which is the same character the workspace route showed before its fix — 0 on
one production run of three where local gave 0.324 three times out of three. Something about
timing decides whether the shift lands inside the measured window.

Not chased, because a single observation names no element. `perf:lighthouse` now prints the
`layout-shift-elements` audit whenever CLS is non-zero, so the next occurrence identifies itself
rather than costing a Lighthouse trace and twenty minutes. Worth acting on the first time a run
reports an element; worth nothing before that.

The suspects worth checking first, if it does recur: the hero graphic is `absolute` in the `sm`
band and static above it, and the gradient behind the hero is sized from the section rather than
from the document.

## ~~The skeleton buys first paint and pays for it in largest paint~~, 26 August 2026

After the footer fix, largest contentful paint is the only metric on `/w/[id]` below 94 — it scores
**84 at 2.7 s**, holding there across every sample while everything else sits at 94 or above.
The README points at it as the next target. This is what it is.

Lighthouse's phase breakdown: **TTFB 636 ms, load delay 0, load time 0, render delay 2,100 ms**.
Load delay and load time at zero mean the element is text rather than a resource — it is the chat
panel's empty state, _"Answers cite the passages they come from, so you can check them."_ Nothing is
waiting on the server either: unthrottled, `curl` has the complete document 25 ms after the first
byte. That is a different network from the throttled run above and settles nothing about it on its
own — the zeros do that — but it rules out the backend as a place to look.

**It is React's streaming swap.** `loading.tsx` makes the segment a Suspense boundary, so the
skeleton is sent first and paints — that is the 0.9 s first contentful paint. The real content
follows in the same response inside `<div hidden id="S:0">`, and a `$RC(` script moves it into
place. Verified in the served HTML: the empty-state text sits inside that hidden div, and the one
`$RC(` call in the document comes after it. Hidden content cannot paint, so LCP waits on a script,
and under 4× CPU throttling it waits behind the rest of the page's JavaScript.

So the skeleton buys first paint and pays for it in largest paint. The two metrics are in tension
by construction, and this route currently spends 0.9 s to get 2.7 s.

**Deleting `loading.tsx` was assumed to cost the zero layout shift. It does not.** A review argued
the cost was misnamed, and measuring settled it — three runs each against one local production
build, boundary present and absent:

| `/w/[id]` guest, local   | with `loading.tsx` | without    |
| ------------------------ | ------------------ | ---------- |
| Performance, median      | 87                 | **92**     |
| First contentful paint   | 1.0 s              | **0.8 s**  |
| Largest contentful paint | 3.8 s              | **3.3 s**  |
| Cumulative layout shift  | 0                  | **0**      |
| Total blocking time      | 130 ms             | **100 ms** |
| Speed index              | 1.0 s              | **0.8 s**  |

Better on every metric, including the two the boundary is supposed to buy. Layout shift stays at 0
because without the boundary nothing streams in late: the document arrives complete, and the footer
is in its final place at first paint. First paint does not suffer either, because the data behind
this route takes about 190 ms — the skeleton is covering a wait that is not there.

**Closed: kept, and now for a measured reason rather than a guess.** The first version of this
paragraph argued the boundary was insurance against a cold Neon compute — plausible, untimed, and
the fourth argument in a row about this file that nobody had checked. What settles it is that
**Lighthouse as run here only ever performs a cold full-page load, and the skeleton exists for a
navigation.**
Entering `/w/[id]` from `/account` on a throttled connection, five runs each:

| Entering the workspace | with `loading.tsx` | without  |
| ---------------------- | ------------------ | -------- |
| Progress bar appears   | 290 ms             | 285 ms   |
| Destination commits    | **460 ms**         | 1,670 ms |
| Content visible        | 2,150 ms           | 2,150 ms |

Content arrives at the same moment either way; what differs is when the page that was clicked
appears. The bar rises in both columns, so the boundary is not the difference between feedback and
none — instrument it alongside `[aria-busy]` before re-running any of this, or the result reads
"nothing on screen" and is wrong. Five Lighthouse points for 1.2 s on the destination rather than on
the page left behind is a trade worth making, and
[ADR 045](decisions/045-what-the-loading-skeleton-buys.md) records it at that size.
`e2e/workspace-shell.spec.ts` guards it, falsified by deleting the file.

The guard layout above it is unaffected either way: it exists so `notFound()` runs before the
response flushes, which is a stronger position without a boundary below it, not a weaker one
([ADR 041](decisions/041-the-workspace-shell-is-a-layout.md)).

Worth recording that the explanation for this gap has now been wrong three times — bundle weight for
four versions, then the footer, then this entry's own claim about what removing the boundary would
cost — and that the reason for keeping the file was wrong a fourth. Every one of them was replaced
by a measurement rather than by a better argument, and every one of them sounded right.

## ~~Switching conversations names nothing~~, 26 August 2026

Measuring the loading boundary ([ADR 045](decisions/045-what-the-loading-skeleton-buys.md)) turned
up a case nobody had looked at. `/w/[id]/c/1` → `/w/[id]/c/2` is the most frequent navigation in the
app, and the loading skeleton never appears on it: `skeletonShown: 0` across ten runs, with the
boundary and without it. React shows a Suspense fallback for a boundary being _mounted_, and that
one is already mounted by the time the reader is inside the workspace — a transition updating it
keeps the old subtree on screen by design.

**A `loading.tsx` at `c/[chatId]` would fire, though**, which an earlier reading of this got wrong by
reasoning instead of measuring. Next keys each `LoadingBoundary` by its router cache segment, so a
boundary below the changing segment gets a new key per `chatId`, unmounts and remounts. Tried: it
appears at 144–346 ms against a ~600 ms navigation, in four runs of five.

That makes it an option rather than the answer. It replaces the transcript with a skeleton on every
switch, and by this project's own argument for the workspace skeleton — that its value is naming
_what_ is loading — blanking the conversation you can still read is the weaker trade at 600 ms.

**It is not silent, though.** The progress bar
([ADR 024](decisions/024-a-bar-for-the-gap-before-a-route-paints.md)) rises at ~300 ms against a
~600 ms navigation, throttled to 400 ms latency and 4× CPU. Worth stating because a harness watching
only for `[aria-busy]` reports this navigation as having no feedback whatsoever.

So what is missing is narrow: the bar reports that a fetch is open, not _which_ conversation is
opening. The clicked row does not mark itself, so on a slow connection two clicks in a row are
indistinguishable. `useLinkStatus` (Next 15.3+) gives a link its own pending state and is the shape
that fits — the list already owns the active-item styling.

Small, and worth doing for the same reason the skeleton is worth five Lighthouse points: telling a
reader _what_ is loading is a different message from telling them _that_ something is. Not urgent at
600 ms on a warm local database.

**Done.** The clicked row takes the selected look immediately and spins in place of its message
icon; every other destination dims and the row controls close. `aria-busy` marks the one opening,
`aria-disabled` the ones held back. `aria-current` is left alone until the navigation commits — the
visual is optimistic, the semantics stay true.

Selection had to _move_, not just be added. The outgoing row keeps `bg-muted font-medium` from
`aria-current` until the navigation commits, so with the highlight merely added to the clicked row
two rows read as chosen at once, and dimming the old one left it looking selected-but-disabled. The
rule is now "while something is opening, that row owns the selected look".

A **`loading.tsx` at `c/[chatId]`** was written, measured and deleted. It fires, but it cannot be
delayed: a Suspense fallback shows the instant the boundary suspends. Thresholding it the way
[ADR 024](decisions/024-a-bar-for-the-gap-before-a-route-paints.md) thresholds the bar would have
meant lifting the pending id into a context and running a timer, and at the 600 ms measured here the
skeleton would have appeared for ~300 ms and vanished — the flicker a threshold exists to prevent.
Blanking a transcript the reader can still read was the weaker trade either way.

- **It announces nothing, deliberately — for now.** The spinner is `aria-hidden`, `aria-busy` on a
  link is a global attribute assistive technology largely ignores, and `aria-current` stays on the
  outgoing row on purpose. So the whole message travels visually. A polite live region would close
  it — the pattern is one file away in `app/(app)/w/[workspaceId]/loading.tsx` — but it would speak
  on every switch, which at ~600 ms is plausibly worse than silence, and a navigation already
  changes what a screen reader is reading. Left undecided rather than built, because the way to
  settle it is to hear it, not to reason about it.

  One consequence to know before reopening: mid-transition the outgoing row is both
  `aria-current="page"` and `aria-disabled="true"`, which reads as "current page, disabled". That
  is accurate — it is still the current page, and it is no longer a destination — but it is the
  kind of pairing worth having on paper before someone reads it as a bug.

- **Not extended to the header's Workspace link, deliberately.**
  [ADR 045](decisions/045-what-the-loading-skeleton-buys.md) says the skeleton stops paying for
  itself if the destination gets named on the way into the workspace. Putting `useLinkStatus` on
  that link would do exactly that and would reopen the five points. A conversation row is a
  different navigation; the header link is the one the ADR is about.

## ~~A unit flake with no name, and nothing to absorb it~~, 27 August 2026

One `pnpm test:coverage` run failed a single test out of 886 while the conversation-switch work was
being finished. **Which test is not recorded**: the output was piped through `grep` for the summary
line, so the failing name scrolled past with everything else. Not reproduced since — fifteen runs of
the file most likely to hold it (`components/chat/conversation-list.test.tsx`, the one being written
at the time — the wrong file, as it turned out) and four full coverage runs, all green.

The incident is thin. What it exposed is not.

**The unit suite has nothing to absorb a flake.** `vitest.config.ts` sets no `retry`, and `verify`
runs `pnpm test:coverage` once, with no rerun and no `continue-on-error`. Playwright is configured
the other way — `retries: process.env.CI ? 2 : 0` — so an E2E flake costs a retry and a unit flake
costs the pull request. `e2e` also declares `needs: verify`, so one unlucky unit test stops the
browser suite from running at all.

**The fix is not `retry: 2` on vitest.** That buys green pull requests by discarding the evidence,
which is the trade this project refuses everywhere else. What was missing is the ability to _name_ a
failure when it happens: CI prints to a log nobody keeps, and locally the output was thrown away by
the same command that checked it.

**Half of this is now done: the naming half.** Both vitest configs write a junit report beside the
default reporter, and `ci.yml` uploads each under `if: ${{ always() }}`. That condition was got wrong
first: `!cancelled()` was chosen on the belief that it survives a cancelled run, and it does not —
it skips there exactly as `failure()` does, and only `always()` runs. A job past `timeout-minutes` is
cancelled, so the hang is precisely the run the first version would have thrown away. `outputFile` is
not optional either — without it the junit reporter prints to the same stream that lost the last one.

Playwright had to move for this to hold locally. Its `outputDir` defaults to `test-results/`, the
directory it empties at the start of every run, so `pnpm test:e2e` deleted the report `pnpm test`
had just written — this entry's own complaint, one command later. It writes to
`test-results/playwright/` now.

Falsified rather than assumed: a test was broken deliberately, the run's output sent to `/dev/null`,
and the failing name read back out of the file alone. It reads
`ConversationList > marks the conversation being opened, and only that one`.

**And then it named the thing, on the first run that failed after it went in — which was not a
flake.** `lib/usage/client-ip.test.ts > refuses to run without a secret rather than storing the
address`, read straight out of the artifact. `hashClientIp(ip, secret = process.env.AUTH_SECRET)`
takes the secret as a defaulted parameter, so passing `undefined` reads the environment rather than
meaning "none". Any shell that exports `AUTH_SECRET` — every E2E command here does — turned that
guard green without it holding. Deterministic in both directions once seen, which is exactly why it
looked random: the runs that failed and the runs that passed were in different shells.

The test now stubs the variable rather than assuming the shell lacks it. **No retry was added and
none is needed** — the one sighting that started this entry was never a flake, and a retry would
have hidden a guard that had quietly stopped guarding instead of surfacing it.

## `temperature: 0` does not make the rewrite reproducible, 28 August 2026

Found while measuring the rewrite prompt, and true of every `generateText` call here, not just that
one. Two runs of an identical prompt against the same corpus disagreed on two of ten rows:
`"what about the deposit?"` declined once and returned "What about the deposit for a cat?" the other
time, and `"how much is it?"` differed only by a capital letter.

`lib/ai/rewrite.ts` sets `temperature: 0` and says "the same follow-up has to rewrite to the same
question, or a bug report cannot be reproduced from it". True as an intent, false as a description of
the provider — temperature bounds sampling, and nothing here promises determinism across requests.
The comment now says which of those it is.

**What it costs today is small and worth naming.** Aggregates are stable: recall@3 came out 1.00 on
both runs, so `eval/report.md`'s headline is a number two people would agree on. A single row's
rewrite text is not, so quoting one in a document is quoting an example. And a reader reporting "it
searched for the wrong thing" cannot have that reproduced by asking again, which is the case the
original comment was written for.

**Not obviously fixable, which is why this is a note rather than a task.** Seeding is not exposed by
the provider. Caching rewrites by conversation hash would make a report reproducible and would also
serve a stale rewrite after a document changed. The honest options are to stop asserting
reproducibility, which is done, or to pin the model version and re-measure the variance — worth
knowing whether two of ten is typical or was a bad pair of runs.

## `actions/cache` v6 shipped with its save path unexercised, 2 September 2026

Found reviewing Dependabot [#295](https://github.com/Patrascu-Lucian/CiteSeek/pull/295), which took
`actions/cache` from v4 to v6 in `.github/workflows/model.yml`. Merged on six green checks, and the
green covers half the diff.

**The job log proves the restore and says nothing about the save.** `actions/cache/restore@v6` hit
the primary key and reported "Cache restored successfully"; the run then went straight to post-job
cleanup. The save step is `if: success() && steps.model-cache.outputs.cache-hit != 'true'`, so a
primary-key hit skips it. `actions/cache/save@v6` has never run.

**The unexercised half is the one carrying the reasoning.** The restore/save split exists because
`actions/cache`'s own post-step writes even when the job failed, persisting a partial cache the next
run reads as a hit. That guarantee lives entirely in the step that has not executed.

**Two changes in v6 land on exactly that path.** v6.0.0 migrated the action to ESM. v6.1.0's release
notes name handling a cache write error under a read-only token, and a save-only warning change —
and `model.yml` runs `permissions: contents: read` with save-only. Not evidence of a defect; it is
the intersection where one would show up.

**Merged deliberately rather than tested first, because the blast radius is a slow job.** A broken
save is either red on the next pull request touching `lib/local/**`, revertible in one line, or a
silent no-op that costs a refetch — 14,780,418 B at 65 MB/s in the run above. Forcing a miss would
have meant a commit on the Dependabot branch, which stops Dependabot managing it, or a throwaway
pull request. Neither is worth a slow job.

**The trigger**: the key is `model-${{ hashFiles('lib/local/generate.model.test.ts') }}`, so the
save step runs only when that one file changes. Next time it does, read the model job's log for a
successful save, and confirm the run after it restores from what v6 wrote. Until then this is
recorded rather than open.

**One number to check while there.** The comment above the save step says an unrelated edit
"re-downloads 31 MB", and the restore log reports 14 MB transferred before `unzstd`. Probably
compressed against extracted, but the save log prints the size it uploads, so the run that closes
this entry is also the one that settles which number the comment should carry.

## `/account` cannot own its own sign-in failure, 3 September 2026

Found planning the copy for a failed provider link. `OAuthAccountNotLinked` is thrown for two
different situations, and the plan assumed each page could state the meaning true where it is:
`/sign-in` for the cold case, `/account` for a link attempted from a session.

**`/account` never receives the error.** `@auth/core@0.41.3`'s `src/index.ts` builds the failure
redirect as:

```ts
const pageKind = (isAuthError && error.kind) || "error";
const pagePath =
  config.pages?.[pageKind] ?? `${config.basePath}/${pageKind.toLowerCase()}`;
const url = `${internalRequest.url.origin}${pagePath}?${params}`;
```

`OAuthAccountNotLinked extends SignInError`, and `SignInError.kind = "signIn"`, so the redirect
resolves to `pages.signIn` — `/sign-in` here. `redirectTo: "/account"` governs where a _successful_
sign-in lands and nothing else, and `params` carries only `error` (plus `code` for credentials), so
the callbackUrl that would identify the account flow is dropped.

**Nor can the server action catch it.** `linkProviderAction` redirects the browser to the provider
and is finished; the throw happens later, in the `/api/auth/callback/:provider` handler.

So the copy on `/sign-in` has to be true of both situations, which is what shipped: it names the way
through rather than the cause. The two throw sites are `handle-login.ts:188` (signed in, that
provider account belongs to another user) and `:250` (not signed in, the address already exists).

**What would let each page speak for itself**: a custom `pages.signIn` that reads a marker set before
the OAuth hop — a short-lived cookie, since the querystring does not survive. Worth doing only if a
reader is observed getting lost, and worth knowing that it is a cookie's worth of work rather than a
config option.

## Nothing unlinks a provider, 4 September 2026

Raised in review of the v1.5.0 diff. The Sign-in methods card adds and never removes. Someone who
links the wrong Google account — the work one rather than the personal one — has no way back short
of "Delete your account", which cascades their documents and conversations with it.

The card's own copy invites the question: _"Any of these reaches the same account."_ A reader who
takes that in will look for the inverse.

**Deliberately not built yet, because the invariant is the work.** Removing the last provider makes
an account unreachable — no session to link from, and the sign-in page cannot adopt it, which is the
whole point of [ADR 051](decisions/051-linking-a-second-provider.md). So an unlink control has to
refuse when one method is left, and refusing is a state the card does not currently have.

Worth doing when a second reader has actually linked two providers. Until then it is a control for
a situation nobody is in, and the failure it prevents costs one extra sign-in rather than any data.

## Deferred from the v1.5.0 review: two mechanisms, not defects, 5 September 2026

Both were raised twice and are left deliberately.

**A provider button renders whether or not its credentials exist.** Filtering `AUTH_PROVIDERS` on
`process.env[...]` would turn "wrong order, silent" into "wrong order, the button is absent", which
a preview shows you — the same argument as the `trustHost` outage, where production was the first
place the code ever ran. Not taken now because `auth.ts` builds its provider list from the same
constant, so an unset id would stop a provider being _configured_ and not merely offered, and the
E2E suite asserts the Google button is visible. Doing it means deciding what the test environment
sets, which is a change to make on its own rather than inside a release.

↳ **And `.env.example` oversells previews.** It says Google "accepts several authorized redirect
URIs on one client, so preview deployments can be added instead of needing a second client". True
per URI, but Vercel preview URLs carry a per-deploy hash and Google does not accept wildcards, so
there is no finite set to register — only a stable per-branch alias would work. GitHub has the same
limitation for the same reason, so previews have never had a working OAuth round trip here.

~~**`/account` is outside the axe sweep.**~~ **Closed, 9 September 2026.** It needed a session and
the sweep runs anonymously, so the page went unscanned from the milestone that built it.
`e2e/account-a11y.spec.ts` scans it in both themes, signed in and as a guest — two different pages,
and the guest one was as unscanned as the other. The axe helpers moved to `e2e/axe.ts` because the
sweep takes `test` from Playwright and this takes the signed-in fixture; sharing the helper was
cheaper than making one file serve both.

**What it does not cover, and no automated check would**: the avatar is `aria-hidden`, so axe skips
it entirely. Its contrast is arithmetic — the tokens are achromatic, so `Y = L³` and the ratio falls
out exactly — recorded where the component is rather than measured here.

## Resend fails the residency rule, 6 September 2026

Run as the first step of the email-sender work, before any account was opened, because the answer
decided the vendor. It did: the account is with Scaleway, for the reasons below.

**Region selection does not move stored data.** From Resend's own documentation
(`resend.com/docs/dashboard/domains/regions`):

> Region selection controls where your emails are routed and sent from. It does not control where
> customer data is stored. All account data, including email metadata, logs, and API records, is
> stored in the United States regardless of the sending region you select.

So `eu-west-1` dispatches from Ireland while message content, delivery logs and account records sit
in the US. A GDPR Article 28 DPA is pre-signed for every account, which binds the
processor's obligations and says nothing about where it processes.

**That is disqualifying here, and specifically on the half this project does pin.** The privacy page
claims Frankfurt for the application and the database, "pinned in configuration rather than left to
a default", and the README is careful that "EU-hosted" is exact about **storage** and silent about
where the model runs. Resend fails the storage half. A magic-link email carries an address and a
sign-in URL, so the stored message content is personal data.

**Consequence: the Auth.js Resend provider stops applying.** `sendVerificationRequest` is a
`fetch`, so a hand-written provider against an EU vendor's REST API is roughly fifteen lines — a
provider function and a test, not a redesign. The entry above estimated "a few lines" for an email
provider and that still holds; the "four lines" figure belongs to
[ADR 051](decisions/051-linking-a-second-provider.md) and is about adding an **OAuth** provider,
which is a different job.

**SMTP was considered and not chosen.** `@auth/core` ships a generic `providers/nodemailer`
alongside `providers/resend`, and Scaleway offers SMTP, so configuration could have replaced the
hand-written provider. The reason not to is dependency rather than effort: `nodemailer` is an
_optional_ peer of `next-auth@5.0.0-beta.32` and is not installed here, so the SMTP path adds a
runtime dependency where a `fetch` adds none — and short-lived serverless functions are a poor fit
for holding an SMTP connection.

**Candidates, none yet verified to primary sources.** Scaleway Transactional Email (French, Paris
`fr-par`, 300 emails/month then €0.25/1,000, REST API and SMTP) reads as the closest fit. Brevo and
Mailjet are the other EU-domiciled options. Whichever is chosen, the check to run before opening an
account is the same one Resend failed: **where is message content stored**, in writing, and does the
DPA name an EU region — not merely an EU sending endpoint.

**And the same question is owed to Vercel and Neon**, where it has not been asked. `vercel.json`
pins `"regions": ["fra1"]`, so that half is at least visible in the repository. Neon's region is
not: it lives in their console, and the only `eu-central-1` in this tree is a fake connection
string in a test. So the privacy page's "pinned in configuration" is verifiable for one of the two
and taken on trust for the other — which is the shape of claim this entry just disqualified a
vendor over.

↳ **Scaleway passes the same check, on its DPA rather than a support answer, 6 September 2026.**
Article 11 of `DPA_2024_ENG`:

> 11.1. Scaleway Services are located within the European Union by default. When the Services are
> offered in several regions or availability zones, it is up to the Client to select the location of
> its choice during the order.
>
> 11.2.2. not to transmit, disseminate or store Personal Data in a country outside the European
> Union, without having expressly informed the Client in advance

**Read it precisely: 11.2.2 is a notification duty, not a prohibition.** Non-EU storage is
permitted _with prior notice_, so this is not a guarantee that data never leaves the EU. The
difference from Resend is still decisive without overstating it — Resend states unconditionally
that data is stored in the US; Scaleway contractually cannot move it without telling us first, and
defaults to the EU. Standard Contractual Clauses appear in 11.2.3 as a fallback for a transfer that
would have to be disclosed anyway, rather than as cover for routine storage abroad.

The distinction matters because this entry feeds the privacy page, and "never leaves the EU" is the
version we could not support.

Corroborating, and **read from a summary rather than the list itself, so treat the countries as
unconfirmed**: the sub-processor list appears to name none for Transactional Email, which would mean
it runs on Scaleway's own infrastructure, and the US-headquartered entries (Equinix, Iron Mountain,
Digital Realty) are colocation providers whose processing is in the EU — a US parent with EU
processing, which is the distinction the check exists to make. Re-read the list directly before any
of this reaches the privacy page.

**What the DPA does not settle**, and is worth one support question rather than blocking on: how
long delivery logs holding recipient addresses are retained. Location was the disqualifying test and
it passes; retention is a claim the privacy page will need to make.

↳ **Decided in [ADR 052](decisions/052-a-sender-chosen-on-where-the-mail-is-stored.md)**, which
carries the reading of Article 11 and what the privacy page may claim on it.

## What the floor lets through, and what the model does with it, 11 September 2026

`README.md` names the relevance floor's leak as the open gap: at the shipped `0.40`, **5 of 10**
unanswerable questions in the golden set clear it and reach the model. That number was measured.
What happened next was not — `eval-retrieval.mts` calls the model only for the rewrite, so the
sweep is arithmetic over distances and stops there. The README guessed: _"they reach a model
instructed to answer only from the passages it was given — so the failure is a weak answer rather
than an invented citation."_

`pnpm eval:refusals` checks it. Three runs over the five, answers verbatim in `eval/refusals.md`.

**The guess is right about the dangerous half.** Fifteen refusals, zero invented content, zero
out-of-range markers. Every one correctly said the documents do not cover the question, and several
went on to name what they do cover, which is what rule 7 asks for. Nothing here hallucinates.

**Rule 4 is violated, and that is mechanically checkable.** It says never attach a marker to a
refusal — _"if you are saying the passages do not answer the question, cite nothing at all."_ Four
of fifteen did, hanging markers off the survey sentence:

> The provided documents do not contain information about parking. They cover the tenancy terms
> regarding pets, subletting, and guests [1][2].

The markers are in range and the claim they support is true, which is what makes this interesting:
it is a defensible sentence the prompt forbids. Either the rule is too strict — a citation on
"here is what these passages are about" is not the failure the rule was written to stop — or the
model needs telling more precisely. **That is a prompt question, and it is a day against this
harness rather than two weeks of entailment machinery.**

**Rule 7 is murkier, and the count depends on reading.** It forbids opening with _"a phrase like
'the provided passages' or 'the context does not contain'"_ while explicitly endorsing _"say plainly
that the documents do not cover it"_. Of fifteen openers: 3 use the endorsed form ("The documents do
not cover…"), 4 say "The documents do not contain information about…", and 8 say "The provided
documents do not contain information about…". Only the last group clearly echoes both forbidden
phrases. So somewhere between 8 and 12 of 15 open by describing the inputs — and the spread is the
finding, because a rule whose violations cannot be counted without interpretation is a rule that
cannot be enforced by a test either.

**One run would have answered this wrongly**, which is why the harness does three. The committed
report carries the latest run. Before it existed the same measurement was run by hand, and the **first of
those returned 0 of 5** — a clean sheet, and the conclusion "the prompt holds, stop here". That run
is not in `eval/refusals.md` and cannot be reproduced from it; it is recorded because it is the
reason `REFUSAL_RUNS` defaults to 3 and the report prints a spread rather than a number. Retrieval
is deterministic, so it is settled once outside the loop and the runs differ only in what the model
said.

**What this does not settle.** Whether a second signal would separate the 16 answerable from the 5
unanswerable questions inside the overlap band is untouched — this measures what the model does with
the leak, not whether the leak can be closed. But it reorders the work: the leak's cost is a
rule-breaking refusal rather than a fabricated answer, so the prompt is the cheap thing to try
first, and it should be re-measured here before anything is built on top of it.

↳ **Both rules were rewritten and measured, 12 September 2026. One shipped.**

**Rule 7 is fixed: 15 of 15.** Every opener is now "The documents do not cover…", the form the rule
already endorsed. The old version banned two example phrases — "the provided passages" and "the
context does not contain" — and the model wrote "The provided documents do not contain information
about…", dodging both literals while committing the sin. Naming the wanted shape worked where
naming two unwanted phrases did not, and that is the transferable part: a prohibition the model can
satisfy on a technicality is one it will satisfy on a technicality.

**Rule 4's rewrite changed nothing and was reverted.** Scoping the ban to the whole reply rather
than the refusing sentence left the rate where it was. Across every run taken, with the rule and
without it, the count sits between one and three of five and moves as much between two runs of the
same prompt as it did between the two prompts — so the rewrite is indistinguishable from nothing.
`eval/refusals.md` carries whichever triple the last run produced; the range is the finding, not
the triple. Reverted for two reasons: a wording change that moves no measurement is
churn, and the rest of this entry argues the rule may be wrong, so sharpening it would harden a
position that is meant to be open. Rule 4 ships exactly as it was, and `prompt.test.ts` now points
at this entry rather than implying the rule works.

**Because the measurement says it may be the rule that is wrong.** The citations are deterministic
per question, and they are two different shapes:

- _"What is the warranty period on the hydraulic pump?"_ → **"The documents do not cover the
  warranty period; they mention that defeating the guard interlock voids the warranty and the CE
  marking, but do not provide specific durations [7]."** That is a partial answer. The passages do
  say something adjacent, it is cited, and the specific question is declined. ADR 017 forbids a
  refusal that cites because it would be _"claiming a source for a claim it did not make"_ — here a
  claim is made and the source is real.
- _"Does the press come in a wider bed size?"_ → the same opener followed by a table of contents
  carrying **[1][2][3][4][5][6]**. That is the shape rule 4 exists to stop.

So the rule bundles a behaviour worth keeping with one worth removing, which is why no wording
separated them. **The next move is a decision, not a phrasing**: either rule 4 permits a citation on
a sentence that answers something adjacent, or refused turns have their markers stripped where ADR
017 already strips them structurally. Both are cheap; they differ in whether the reader is allowed a
sourced "here is what we do have".

**Also worth recording: this was known and a rule was already written for it.** The comment on
`prompt.test.ts`'s refusal test says _"Reproduced against the real model: one run in four cited
passages while saying they did not contain the answer."_ That is this defect, observed in August.
A rule was added, and the measurement built for something else is what showed the rule never worked.

↳ **The permissive wording was tried too, and the harness cannot tell any of them apart, 12
September 2026.** Rule 4 rewritten per statement — cite a sentence the passages support even while
declining, never the refusal itself or a list of topics — measured 3, 3, 5 of 5. The shipped wording,
rerun the same day, measured 2, 2, 4. Both were hand runs and neither is in `eval/refusals.md`.
Three wordings of one rule, and their ranges overlap.

**That is a sample-size result, not a prompt result.** The rate sits near 0.3. Telling it apart from
0.10 at 80% power and a two-sided 5% threshold takes about 62 leaked questions per variant; from
0.05, about 36; from 0.15, about 121. The harness has five, and repeat runs do not add independent
evidence — whether a marker appears depends mostly on which question was asked. Reaching 36 means
writing seventy or more unanswerable questions at the observed leak rate, to settle a wording.

**So rule 4 stays as shipped, and rewording it stops.** If the topic-list shape — six markers on
"here is what the manual covers" — is worth removing, the place is the parser, beside the structural
refusal ADR 017 already enforces in code, rather than a fourth wording. The question the harness was
sized for it answers cleanly: no invented content and no out-of-range marker, in every run of every
variant.

**One dead end not to repeat:** classifying cited sentences with a regex for "cover" counted every
reply as a topic list, because every opener is now "The documents do not cover…". Sorting the shapes
needs the clause after the refusal, not the whole reply.

↳ **"Deterministic per question" was wrong, 14 September 2026.** Which refusal carries a marker
moves between runs of one configuration, not only between wordings. Runs of three that carried a
marker, in the three committed versions of `eval/refusals.md` (#348, #350, #354):

- the warranty period on the hydraulic pump: 2, 3 and 3;
- a wider bed size: 0, 1 and 2;
- the fire evacuation arrangements: 0, 2 and 0;
- parking: 2, 0 and 0;
- the size of the support team: 0, 0 and 0.

Neither the harness nor the chat route sets a temperature, so nothing made a reply repeat, and each
quote above is one sample. The two shapes are real, and the question still matters most — warranty
in 8 of 9 runs, the support team in none — so the sample-size note's "depends mostly on which
question was asked" holds, and so does its conclusion. Reading one run's shape as the question's
shape does not.

↳ **Fifteen more, written to sit near the floor, and the prompt held for every one,
14 September 2026.** `UNCOVERED_SET` in `eval/golden-set.ts`: each question names something one
document is about and asks for a detail it does not cover, written before any distance was measured.
All 15 clear the shipped floor, and 9 sit below 0.332 — the lowest distance of any unanswerable
question in the golden set, and so the region a banded floor would have accepted without a second
look. The nearest, at 0.220, is closer than any answerable question.

Across three runs the model refused all 45 replies and invented nothing, including the questions
built to invite an inference: an upgrade rule where only the downgrade is written, a garden where only
the exterior is, a Severity 1 resolution target where only Severity 3 and 4 are mentioned. So the
leak's cost on the adversarial set is what it was on the golden one — a marker, not a fabrication.

**The markers are the set's, not the product's.** 13, 11 and 11 of 15 replies carried one, against 2
of the golden five in every run: a question asking about the edge of a topic draws a citation to the
topic. The rate is high enough that a change to it is now measurable in principle — halving it needs
about 24 leaked questions per variant, and the two sets leak 20 — which is what the parser idea above
would need before it is worth building.

↳ **Two cheap second opinions, measured over what the floor admits, and both lost,
14 September 2026.** The criterion was written down before the run: at zero added refusals, a
signal had to remove more unanswerable questions than simply tightening the distance floor does.
Tightening removes 2 of the golden five and none of the adversarial fifteen. The top lexical rank
removes none of either, and neither does the distance margin to the eighth passage, which starts
removing questions only once it may refuse an answerable one too.

**Lexical rank does worse than nothing on the adversarial set: it points the wrong way.** Those
questions rank higher on word overlap than the answerable ones, a median of 0.40 against 0.20,
because naming something a document is about is what puts them near the floor in the first place.
It is ADR 021's result arriving one layer up: word overlap cannot tell a covered detail from an
uncovered one when both use the document's words.

What this leaves is an entailment check, the one kind of signal that reads whether the passages
answer the question rather than whether they are about it. And the refusal measurement above says
the model already declines every one of these, so such a gate would buy a structural refusal and
fewer markers, not fewer invented answers.

↳ **Decided, 14 September 2026 (ADR 055).** The floor stays at `0.40`, still the only gate before
generation, and is described as a filter rather than a proof. No second signal ships: the banded
design fell to nine questions below its lower edge, both cheap signals lost to tightening the floor,
and the entailment gate was not built because every reply past the floor was already a refusal. The
markers on those refusals are the one part of this entry still open.

## An advisory with nothing to upgrade to, 10 September 2026

Three Dependabot alerts before v1.7.0. Two were a version bump; the third stays open, and closing
it is a click rather than a commit.

**sharp and js-yaml are fixed by raising a floor.** Both were already pinned in
`pnpm-workspace.yaml` to collapse duplicate copies, and `sharp: ^0.35.3` was itself what held the
vulnerable copy in place — next had already resolved the patched 0.35.4 and the override was
pulling it back down. Raising the floor deduplicates _and_ patches. `js-yaml` is dev-only, reached
through eslint.

**Nothing imports sharp at all.** `next/image` is used on no route, so sharp is present only as
next's optional native dep and is never invoked. The accurate mitigation is not "we do not decode
AVIF" but that the code path does not exist in this repository.

**`adm-zip` has no fix, and two tools describe that differently.** GitHub's advisory
(GHSA-vwc7-r8mq-g2x9 / CVE-2026-76845, moderate, CVSS 6.8) states affected `>=0.5.9 <=0.6.0` and
**patched versions: None**, which is what Dependabot reports. `pnpm audit` says `>=0.6.1` — npm's
own feed, naming a release that was never published; 0.6.0 is the latest on the registry. Quoting
`pnpm audit` as "the advisory" would put a fix range in this file that cannot be installed, which
is the ADR 052 failure one surface over: the primary source is the GHSA, and it says None.

**Unreachable, and known rather than assumed.** `pnpm why` puts the only path at
`@huggingface/transformers → onnxruntime-node → adm-zip`. Inside that package, `adm-zip` appears in
exactly two files — the dependency declaration and `script/install-utils.js` — and nothing under
`dist/`, the runtime entry, reaches install-utils. So it is install-time only. That postinstall is
**denied** in `allowBuilds`, and a denied script does not run. The advisory also needs a symbolic
link already present at the extraction destination, which is a directory the script creates moments
earlier.

**The alert has to be dismissed by hand**, as "Vulnerable code is not actually used" — no merge can
close it. This entry is the paired record, because a dismissed alert stops reminding you and
`pnpm audit` is not a CI gate here: it appears in no workflow and in no package script, so nothing
in the repository will say when this changes.

**What would change it**: a patched adm-zip shipping, `onnxruntime-node` moving off it, or that
postinstall being allowed. The third is the one to watch — flipping `onnxruntime-node: true` to
chase a local-mode problem would re-enable the vulnerable path without anyone touching this file,
which is why `allowBuilds` carries the cross-reference.

↳ **Something in the repository now says when this changes, 12 September 2026.** The advisory is in
`audit.ignore` in `pnpm-workspace.yaml` by GHSA id, so `pnpm audit` exits clean and reports what
is new instead of failing on this forever. `pnpm-workspace.test.ts` holds the two conditions the
ignore depends on, in the unit suite CI already runs: it fails if `onnxruntime-node`'s postinstall
is allowed while the advisory is ignored, and it fails once `adm-zip` leaves the affected range or
the tree, so the ignore cannot outlive its reason. A scheduled `pnpm audit` job was considered and
not built: it would duplicate Dependabot's alerts, and without the ignore it would have been red
from its first run.

↳ **Decided, and the fix was one day away the whole time, 21 September 2026.** adm-zip 0.6.1 was
published on 11 September — the day after the entry above said 0.6.0 was the latest and called
`pnpm audit`'s `>=0.6.1` a release that was never published. **npm's feed was early, not wrong**,
and nothing re-checked it, because the GHSA still read "patched versions: None" and the alert had
been dismissed by hand. A second advisory against the same package is what made anyone look again:
an entry's declared uncompressed size is allocated before it is validated, so 105 bytes commit
about 1.8 GB. Both advisories are affected up to 0.6.0, so one floor clears both — the override is
`^0.6.1`, the `audit.ignore` entry is gone, `pnpm audit` reports no known vulnerabilities, and
`pnpm-workspace.test.ts` now fails if a version at or below 0.6.0 returns to the lockfile. The
reachability finding above is unchanged: the postinstall stays denied.

## Provider photos, and the two ways to show one, 10 September 2026

The account page draws initials. `users.image` already holds a URL to the reader's photo at GitHub
or Google — written by the adapter since the first OAuth sign-in — and showing it costs more than it
looks.

**Hotlinking is one line and the wrong line.** `img-src 'self' data:` would have to widen to
`avatars.githubusercontent.com` and `lh3.googleusercontent.com`, and every signed-in page view then
makes a request to a third party carrying a `Referer`. That is a new processor relationship formed
by a CSS-adjacent change, and the privacy page's sub-processor list would be wrong the moment it
shipped.

**Storing our own copy is the honest version and is not small.** There is no blob store in this
project — ADR 009's whole point is that uploads are parsed and discarded — so it means choosing one,
which reopens the residency question Milestone 8.6 disqualified a vendor over. It also adds a
personal-data category the privacy page has to name, a deletion path that has to reach it, and a
refresh story for when the photo changes at the provider.

**So initials, and the ADR is owed to whichever of these is ever chosen**, not to the decision to
wait. Nothing about the current page is provisional: initials from a name or an address are what an
email-link reader can have at all, and they are the only thing that works for every way in.

## The maintenance switch needs a deploy, which is most of what it is not, 9 September 2026

`proxy.ts` reads `MAINTENANCE=on` and rewrites every route to `/maintenance` with a **503** and a
`Retry-After`. Measured rather than assumed, because the shape of the whole thing depended on it:
`NextResponse.rewrite(url, { status: 503 })` **does** preserve the status in Next 16.3.4 — `/` and
`/account` answer 503 with the holding page's markup and the CSP header intact, while
`/maintenance` and the static assets stay 200.

**A Vercel environment variable does not take effect without a redeploy.** So this is a switch for
_planned_ maintenance — deploy with the flag on, do the work, deploy with it off — and not a lever
to pull during an outage. That is backwards from what the name suggests, which is why it is written
down here rather than left to be discovered during one.

**Edge Config would give a no-deploy toggle and is deliberately not proposed.** It is a new vendor
surface, and it arrives carrying the same question this project disqualified a vendor over in
Milestone 8.6: where the data is stored, in writing, from a primary source. A read on every request
is a low bar for a residency review, but it is not no bar, and what it buys is a faster path to a
page nobody should see twice a year.

**Why 503 and not 200.** A holding page served as 200 tells search engines and uptime monitoring the
site is healthy — the soft-404 defect in another costume, and this project has paid for that once
already. 503 with `Retry-After` means "ask again later", and crawlers treat it as temporary rather
than dropping the URL.

**Deliberately absent**: any link out of the holding page. Every route answers it, so a button would
land the reader back where they started.

↳ **The footer had six, found 15 September 2026.** The root layout appends `SiteFooter` to every
route, the holding page included, so the page left out its one button while the layout added About,
Contact, Local mode, Privacy Policy, Cookies and Terms — each a 503 straight back. The footer now
drops its links while `MAINTENANCE` is on, and the maintenance spec counts the links on the served
holding page.

↳ **Which makes two readers of the switch.** The proxy decides whether a route answers the holding
page and the footer decides whether to show its links, both through `maintenanceOn()` and both per
request. Neither can see a change until the process restarts: under `next start` the value it
starts with reaches both, and on Vercel the redeploy above does, one deploy for both. If they ever
disagreed, the result would be a holding page with a working footer, or a live site without its
footer links, and neither file would show why.

## A sign-in acknowledgement, and the cookies nobody lists, 12 September 2026

Two ideas raised while deciding the sign-in page's hierarchy, parked here rather than folded into it.

**An acknowledgement line under the sign-in form** — "By continuing, you acknowledge CiteSeek's
Privacy Policy", linking `/privacy`, the pattern Claude's own sign-in page uses. Cheap, and it puts the
policy in front of a reader at the one moment they hand over an address.

**Whether any cookie here needs consent, read from the primary source.** No analytics, advertising or
third-party cookies are set, so the usual reason for a consent banner does not arise. What is set:
Auth.js's session token; its CSRF, callback-url, PKCE, state and nonce cookies for the sign-in flow;
`citeseek.guest`; and `citeseek_theme`. Article 29 Working Party Opinion 04/2012 (WP194) exempts
authentication, security and preference cookies from consent, but with durations three of ours
exceed:

- §3.2: _"Persistent login cookies which store an authentication token across browser sessions are
  not exempted"_. Auth.js's session token lasts 30 days by default, and `auth.ts` does not change it.
  The opinion's own remedy is a _"remember me (uses cookies)"_ note beside the form.
- §3.6: a preference cookie is exempt for a session _"or no more than a few additional hours"_,
  unless a _"uses cookies"_ note sits beside the control. `citeseek_theme` lasts a year.
- User-input cookies are exempt for a session, _"or persistent cookies limited to a few hours in some
  cases"_. `citeseek.guest` lasts 24 hours.

**So the likely remedy is two notes rather than a banner**, which is what the opinion itself
describes, and the acknowledgement line above is where the sign-in one would go. Separately, the
privacy page names only the guest cookie; a list of what is set and for how long belongs there
whichever way this is read.

**Read with the caveat the source needs:** it is a 2012 ePrivacy opinion that predates GDPR, and
national regulators apply it differently. This is a question to settle, not a verdict.

↳ **Decided, 14 September 2026 (ADR 054).** Notices and a list, no banner. The sign-in footer says how
long the session and demo cookies last and links the privacy policy; the theme toggle carries an
accessible description, and the site footer links `/privacy#cookies`, which names every cookie with
its lifetime. One correction to the list above: neither provider declares checks, so Auth.js sets the
PKCE cookie alone, and the `state` and `nonce` cookies are never set here.

## ~~The sign-in page has no primary action anymore~~, 9 September 2026

↳ **Decided, 12 September 2026.** "Continue with email" is the primary button and stays where it was,
below the separator. The providers stay `outline`, for the brand reason below. Email is the one way
in that needs no other account, so it is the one a stranger without GitHub or Google has to find —
and it is the pattern Claude's own sign-in page uses, with the providers quiet and the email button
primary. `e2e/auth.spec.ts` pins the three variants.

Before v1.6.1 the two provider buttons were `variant="default"` and the email button `outline`:
two emphasized routes and a quieter third. Adding the provider marks moved both providers to
`outline`, so all three now sit on `bg-background` with a separator between the pair and the
single.

**The reason was Google's**, and it is not negotiable: its brand guidance puts the four-color G on a
light surface, and the alternative it allows — a monochrome G — is forbidden. Matching GitHub to it
keeps the pair consistent, which is the right call for the pair.

**The consequence is the third button**, which nobody chose. "Continue with email" now reads as
equal in weight to the two providers. That may be exactly right — the commit that added the email
route argued for "three ways in that read like three choices", and this is what that looks like — or
it may be a page where nothing tells a first-time reader where to start.

Parked rather than decided, because it is the same decision as the entry below: how prominent the
email path should be, and what it is called, are one question asked twice. Answer them together.

## ~~The email method has two names, and a reader meets both~~, 9 September 2026

↳ **Decided, 12 September 2026: both names stay.** "Continue with email" is an action, next to other
actions. "Email link" names a stored method on `/account`, beside "GitHub" and "Google", where
"Email" alone would leave a reader asking what an email method is. The two places ask different
questions, so they get different answers.

The button on `/sign-in` says **"Continue with email"**. The account page then lists the method as
**"Email link"** (`PROVIDER_LABELS` in `lib/users/queries.ts`). Same thing, two names, and the
reader who used the first has to infer that the second is what they did.

**A third string exists and does not count.** `scalewayEmail` sets `name: "Email"`, which Auth.js
renders on its own built-in sign-in page — replaced here by `pages.signIn`, so nothing displays it.
Worth stating rather than fixing: changing it would look like progress and move nothing a reader
sees.

**Not obviously a defect in either direction.** "Continue with email" reads as an action beside
"Continue with Google"; "Email link" describes a stored method beside "GitHub", and "Email" alone
there would invite the question of what an email method is. So this is a naming decision to make
deliberately, not a typo to correct — which is why it is parked rather than folded into the release
that noticed it.

Deferred out of the v1.6.1 work, where the surrounding slices were cosmetic and this one is copy
with a small design question inside it.

## ~~The sending key expires because this Organization says so~~, 6 September 2026

↳ **Closed, 10 September 2026.** The first of the two options below was taken: the key was reissued
without an expiry, so rotation is deliberate rather than scheduled. ADR 052 carries the decision and
names when to rotate, because with the fuse gone nothing else will ever raise it. The canary this
entry proposed is no longer needed for the expiry — though the failure mode it was built around,
sign-in mail failing silently for a revoked key or a quota, is unchanged.

**Scaleway keys do not expire unless an expiry is set.** The one-year ceiling in our console is an
Organization-level _maximum credential duration_ — a setting on this Organization, not a limit of
the vendor's. It applies to keys created after it is set and can be removed.

**So the expiry is a decision we made, and it is still open.** The key generated on 6 September 2026 stops
working on **6 September 2027** unless something changes. Two ways out, and they are not equal:

- **Remove the ceiling and reissue without an expiry.** Rotation becomes deliberate rather than
  scheduled. The cost is a long-lived credential on the sign-in path.
- **Keep the expiry and add something that notices.** Honest only with monitoring; without it, this
  is a scheduled outage with a twelve-month fuse.

**What fails is sign-in, and it fails quietly.** No build breaks, no test turns red, no deploy is
involved. The first symptom is a reader who requests a magic link and never receives one — which
looks to them like a broken product and to us like nothing at all. Same shape as
_"A provider's secrets have to exist before the release that ships its button"_ above: a correctness
property no gate in this repository can observe, because the thing that changes is outside it.

**Not an argument against magic link.** A vendor-imposed timer would have been a real cost to weigh
in the credentials ADR; a setting of our own is not. Nothing here counts against the path.

**What would catch it if the expiry stays**: a scheduled send to a mailbox we own, alerting on
failure. Not built; recorded so the option is on the table rather than reinvented during an outage.

## Shipping magic link makes the privacy page's processor list wrong, 6 September 2026

Raised in review of the vendor entries above, and it is the reason this path was parked in the first
place — the Milestone 0 entry called it "not worth the subprocessor entry on the privacy page".
The entry is now worth it, and it is still owed.

`app/(marketing)/privacy/page.tsx` names four processors — Google, Vercel, Neon, GitHub-or-Google —
and closes at `:207` with:

> Nothing is sold or shared beyond the processors listed above.

Scaleway would be the fifth. Ship the sender before the list grows and that sentence is false: the
fourth claim on a user-facing page to outlive the code it described, which Milestone 6 made an exit
criterion and this release has already corrected three of.

`page.test.tsx:39-48` pins exactly the four names, so the page and its test change in one commit —
the rule that has held since Milestone 6. Planned as slice 6 of the milestone; recorded here because
the ordering is what matters: **the list grows in the same release the sender starts sending, not
after it.**

Also outstanding for that slice, and not answerable from the DPA: how long Scaleway retains delivery
logs holding recipient addresses. The page states a retention window, so it needs a number.

## ~~The citation-chip contrast test fails under full-suite load~~, 21 September 2026

`e2e/a11y.spec.ts:309` — "a citation chip is distinguishable from the bubble behind it" — failed
once in a full `pnpm test:e2e` run and passes every time it is run alone. Unrelated to the landing
page work it surfaced during; the chat is not what that commit changed.

Both reads came back as empty strings, which is what `getComputedStyle` returns for a node that is
no longer in the document. The likely cause is the chip being replaced by a re-render while the
answer is still streaming, between `toBeVisible()` and the `evaluate`. **This is a theory** — the
error context was cleaned by the next run before it could be read, so the next occurrence should be
kept.

Two things to fix if it is confirmed:

- the measurement should happen after the stream settles, not as soon as the chip appears;
- `expect(bubbleBackground).not.toBe("rgba(0, 0, 0, 0)")` passes on `""`, so the guard the comment
  above it describes — "a test that cannot fail is worse than no test" — has a hole exactly when
  the node is detached. Asserting both values are non-empty closes it.

↳ **Reproduced on 30 September 2026, and the empty string is the cause.** It failed again under a
full CI-mode run, this time on the **light** theme rather than dark, so it is not palette-specific. The reporter's
message settles the cause:

```
Error: expect(received).not.toBe(expected)
Expected: not ""
    at e2e/a11y.spec.ts:344:36
```

`chipBackground` was the **empty string** — what `getComputedStyle` returns for an element that is no
longer in the document. The chip is replaced by a re-render while the answer is still streaming,
between `toBeVisible()` and the `evaluate`. Retries are on in CI mode, so it passed second time and
reported as flaky rather than failed.

**And the guard above it does not hold.** Line 343 asserts the bubble is not `rgba(0, 0, 0, 0)`; it
passed, because the value was `""`. The comment in that test says a test that cannot fail is worse
than no test, and this is the case it does not cover.

**The fix, now that the cause is known:** measure after the stream settles rather than as soon as the
chip appears, and assert both values are non-empty before comparing them — the second half is one
line and closes the hole regardless of the timing.

↳ **Fixed on 1 October 2026 (#418), and the diagnosis above was half wrong.** The cause of the empty
string is right; "the chip is replaced by a re-render" named the wrong culprit. The suspicion was that
`settled` flipping at the end of a stream turns `copyable` true, which moves the assistant bubble from
being rendered bare into `<TurnActions>` — a re-parent, so a remount. **A probe disproved it**: the live
chip was tagged with an attribute and focused mid-stream, and after the stream ended both the tag and
the focus were still there. So no component changed. The window is narrower than that — between
Playwright resolving the locator and running the `evaluate` — and the test now waits for the stream to
finish, which removes it, plus a `not.toBe("")` so a detached read says so instead of blaming the
contrast. Twelve consecutive runs pass, and repainting the chip `bg-muted` still fails both themes.

↳ **Correction, 1 October 2026: the remount is real after all.** An external review of the 1.9.0
diff showed the probe above could not have seen it — it ran against the fake model's 0 ms chunk
delay, so the stream had ended before the chip was tagged, and the node it compared was already the
rebuilt one. A unit test that flips `streaming` on `MessageList` shows the assistant bubble is a
different element afterwards. The wrapper is always rendered now and only the copy control is
conditional. The 21 September diagnosis was right that a re-render replaces the node, and wrong about when:
it happens as the stream ends, not during it. The paragraph above is kept because its reasoning is
what the review had to undo.

## ~~`check:test-counts` trusts a report that may be from another week~~, 30 September 2026

The script takes a layer and a JUnit path and compares the count in that file against the README's
table. In CI the file is always the one the job just wrote. Locally it is whatever is on disk:
Playwright only registers the JUnit reporter when `CI` is set (`playwright.config.ts:37`), and
Vitest writes its own on every run, so a filtered `pnpm vitest run` leaves a partial one.

Found by running the release checks by hand. `pnpm test:e2e` reported **187 passed**, and
`pnpm check:test-counts E2E test-results/e2e.junit.xml` then failed with "recorded 181" — from a
report dated **14 September**, sixteen days earlier. The message names the README as the thing to
fix, which would have been the wrong edit.

**The dangerous direction is the other one.** A stale report that happens to match the README passes,
and the check reports agreement it never established. That is the same class as the tests in
`docs/code-review-notes.md` that could not fail, one layer out: an instrument reading an input it did
not verify is current.

**What would fix it, cheaply:** have the script refuse a report older than the newest file under the
suite it covers, or older than a few minutes, and say so rather than comparing. `CI=1 pnpm test:e2e`
is the workaround, and is what the release checks used.

↳ **Done, 1 October 2026.** The script refuses a report written more than 60 minutes ago and names
its timestamp. Sixty rather than a few, because in CI the report is read seconds after the job wrote
it, so the threshold never fires there and stays a local guard. Not the "newer than the test files"
version: that would need a per-layer map of which globs each suite owns, duplicating two configs that
would then be free to drift. Falsified on the case that mattered — the same report backdated a week,
with a count that still matched, is refused rather than agreed with.

↳ **A second shape of the same trap, 1 October 2026: fresh but partial.** Running one test file
rewrites the whole report, so `pnpm vitest run README.test.ts` leaves a unit report recording 6 — and
the freshness check passes it, because it is seconds old. Walked into while running the release checks for the
next commit, and the message again pointed at the README. There is no honest check for it: the expected
total is the README's own number, so comparing against it is the thing being tested. The mismatch
message names the cause instead, since being far short is the symptom a filtered run produces.

## ~~A text selection in an answer still does not survive the stream ending~~, 1 October 2026

Found by hand in a WebGPU browser on `/local` while smoke-testing the 1.9.0 release, after the fix for
the answer being rebuilt had landed. The two are separate: that fix is verified to stop the rebuild —
with `streaming` flipped on `MessageList`, the bubble, the `data-answer-prose` container and a text node
inside it are all the same objects before and after, and the regression test pins the bubble. Selection
still goes.

So the cause is something jsdom cannot show, since it models no selection at all. What has been ruled
out: the composer's `focus()` runs on submit, not on settle; local mode is not a separate renderer, it
goes through `ChatPanel` and `MessageList` like the cloud chat.

↳ **Measured on 2 October 2026, and it is upstream.** The renderer rebuilds the paragraph on each
batch of tokens, so the text node the selection is anchored in is gone before the answer finishes.
A `MutationObserver` on `[data-answer-prose]` across one answer, with the fake model slowed to
120 ms a chunk, recorded **13 mutations — `characterData` on the text and `childList` on its `<p>`
— and the selected text node removed from the document.** Nine of the thirteen happened before any
citation chip existed, so resolving the marker is not the cause either.

Two things this rules out, both of which had been suspected: the bubble's own wrapper, which keeps
its identity across the settle, and our marker linking. What remains is the markdown renderer
re-parsing rather than appending, which is not ours to change.

**A selection made after the answer settles survives** — including through a later answer streaming
beside it, with zero mutations in the finished prose. That is the case a reader copying an answer is
in, which is why this stays low.

Recorded as `test.fixme` in `e2e/chat.spec.ts`, which fails for the right reason when enabled
(`Expected: "Accordin", Received: ""`), so it turns green by itself if the renderer ever appends.
Not a 1.9.0 blocker: it predates the release — the rebuild made it worse, not possible — and nothing in
the release claims selection survives. The claim was removed from the commit comment, the review notes
and the release message rather than left standing on one browser's word against jsdom's.

↳ **Fixed, 13 October 2026, and it was never upstream.** The `characterData` mutations above are React's,
not the renderer's: `commitTextUpdate` assigns `nodeValue`, and the DOM collapses a selection inside
replaced text. On a bare `<p>` in Chromium, `nodeValue = old + new` loses the selection and
`appendData` keeps it, so no renderer built on React could have appended its way out. jsdom behaves
identically, which also makes "jsdom models no selection" above false. `useKeptSelection` records the
selection as offsets into the answer's text and restores it after each commit; two component tests and
the un-parked E2E, on a third server whose stream is slowed, fail without it.

↳ **Narrower than that, until the release review.** The DOM moves only a boundary inside the replaced
node, so a selection reaching into it from an earlier node is shortened, not collapsed — and the hook
restored only collapsed ones. It now restores whenever the offsets differ, with a test for each shape.

## ~~Five findings deferred from the 1.9.0 release review~~, 1 October 2026

An external review of `develop` against `main` raised eleven findings. Four were fixed before tagging,
along with two one-line ones (the mutation strip's scope, and the stale security comment above
`allowBuilds`). These five were judged not to block the release. Each is recorded with the evidence
the review gave, because that is the expensive part to reconstruct.

**A copied answer drops the invented-marker warning (medium, needs a decision).** On screen an invented
`[7]` stays plain text and carries an explicit note — _"[7] is not one of the passages found, so it is
not a link. Treat that claim as unsupported."_ The clipboard keeps `[7]` and drops the note, so a paste
reads like a citation with a missing entry. Worse, `lib/ai/citations.ts` deliberately refuses to link
half of a mixed run such as `[1][7]`, because linking one _"would quietly drop the invented one and make
the answer look better sourced"_ — and the clipboard builds its list from `citedMarkers`, whose own doc
comment says it is not the same as the chips on screen. So the paste undoes that rule. Decide what a
paste should say, then pin it: probably build the list from the markers actually linked, and append a
line naming the unresolved ones.

**The `/local` guard on the landing page cannot fail (low).** `landing.test.tsx` checks `href="/local"`
and the absence of `data-prefetch`. Nothing emits `data-prefetch`, and a `next/link` renders as a bare
anchor in jsdom, so the review's probe passed both assertions with a `<Link>` — the exact regression
ADR 028 forbids, since a client navigation would leave this page's CSP governing local mode. The real
guard is an E2E that checks for a document request, as `a11y.spec.ts` already does for the privacy page
and the footer.

**The provenance test is weaker than ADR 057 claims (low).** Of the four strip figures only `0.95` is
checked against a tool's output (`eval/report.md`); `365 ms`, `0.85 s` and `86.81%` are checked against
hand-typed README prose, so editing page and README together passes for any value. Stryker's report is
gitignored. Either have the mutation run write its score to a committed file the test reads, or reword
the ADR to say the figures are cross-checked against the README rather than against the runs.

**Every copy button has the same accessible name (low).** With several answers a screen reader lists
several identical "Copy the answer" buttons and voice control has no unique target. The sibling controls
already solve it — `Edit the question "…"`, `Delete the exchange starting "…"`.

**The question bubble has the same remount as the answer did (low, predates this release).** `deletable`
flips when a turn settles, so the question is re-parented into `TurnActions` and rebuilt. Nothing in
it is focusable, which is why it was left: the fix that landed for the
answer wraps unconditionally, and doing the same here means passing `justify-end` on the wrapper and
accepting a 4px shift from the empty controls slot. Worth doing with the layout checked, not in a
release commit.

↳ **1.9.1, 14 October 2026: four of the five shipped.** The `/local` guard is an E2E that fails on a
`<Link>` (#430), copy buttons are named for their question (#428), the question no longer remounts and
the empty slot is gone rather than accepted (#431), and the mutation figure is checked against the file
the run writes (#432) — the two latency figures still match README prose. The clipboard finding moves
to 1.10.0, where the decision about markers in refusals settles what a paste should carry.

↳ **1.10.0, 14 October 2026: the fifth shipped too.** A copied reply lists only the markers the page
linked and carries the page's own note, invented markers included (#443, ADR 058).

## Two size limits that were never in conflict, 2 October 2026

Raised by the 1.9.0 review sweep and by the 1.9.1 plan as a bug: _273,000 characters per document
against the plan tier's 500,000, so a 300,000-character upload fails with the wrong error._ Checked
before fixing, and **the premise does not hold.**

`extractedCharacters` is a **workspace** total — `sumExtractedCharacters` sums
`length(content_text)` over every document in the workspace (`lib/documents/queries.ts:99`).
`MAX_CHUNKS_PER_DOCUMENT` bounds **one document**. They are not two numbers for the same thing, so
neither is "wrong" for arriving first: a single oversized document is refused per document, and that
refusal names what to do — _"This document produces 1126 passages, above the limit of 600. Split it
into smaller documents."_ Two documents of ~250,000 characters reach the workspace total exactly, so
it is not dead either.

**Measured while checking, and worth keeping.** Binary-searching the real chunker for the character
count at which 600 passages is reached, across four shapes:

| Shape            | 600 passages at    |
| ---------------- | ------------------ |
| Dense prose      | 266,609 characters |
| Short paragraphs | 296,512            |
| All headings     | 300,102            |
| One-word lines   | 298,907            |

A ±6% band, because the chunker merges small segments toward `CHUNK_TARGET_CHARS` rather than
emitting one passage per line. The guess that a document of many hard breaks would produce hundreds of
tiny passages and throw after a few thousand characters is wrong. It also means the 273,000 the usage
view quotes sits inside the band and is a fair approximation.

**What changed instead:** the two comments that invited the misreading. `config.ts` now says its limit
is a workspace total, not a per-document ceiling; `chunking.ts` carries the measured band
and says plainly that the plan limit is not a competing ceiling. The one real defect was that
`chunking.ts` claimed "~250 dense pages" while `config.ts` measured 1,537 characters a page, which
would make it ~173 — two comments assuming different page densities. The page figure is gone;
characters are what the constant is in.

**Lesson for the sweep that found it:** a limit's scope is part of its value. Comparing two numbers
without checking what each one counts produces a bug report that costs more than the bug would have.

## What the 1.9.1 smoke test found, 14 October 2026

The release's smoke test was meant to run on a Vercel preview with the real model. Getting it there
took four steps, and each one was a finding.

**The preview database was three migrations behind (recorded, no action).** Nothing had deployed a
preview since August, so the Neon branch previews use stopped at 8 of 11. `db:check` refused the build
and named the missing three, which is that guard doing its job. Migrating it by hand first reached a
different database that was already current; the host `db:check` prints is what showed that, before
anything was changed. The habit that follows: read the host in the first line before the migrate.

**A provider mismatch fails as polite refusals (medium, open).** With the build fixed, the first
suggested question — answered by name in the handbook — was refused as "nothing relevant". Preview had
`EMBEDDINGS_PROVIDER=fake`, while the demo passages on its database were embedded by Gemini. Read from
the stored vectors: fake ones are word counts, so no component is negative and almost all are zero;
these averaged 399 negative components of 768 and no zeros. A fake question vector against real
passages lands below the floor for every question, and nothing logs it: the reader sees a refusal that
is the product working, and the operator sees nothing. It took four diagnostic steps to find. The floor
itself is chosen from the configured provider per query, so a mismatch also compares against the
wrong provider's threshold. A guard is cheap: compare the configured provider with a fingerprint of
one stored vector in scope, at startup or on the first retrieval, and fail loudly where it disagrees.

↳ **The same silence in CI, found by the 1.10.0 release review (patch work, open).** `lib/db/seed.mts`
prints "failed, 0 passages embedded" and still exits 0, and the integration job seeds with no
embeddings provider and no key, so the demo document fails on every build while "Seed demo workspace"
and its idempotency check stay green — the second only ever exercises the failed path. A failed seed
should exit non-zero, and that job should set `EMBEDDINGS_PROVIDER: fake` as the E2E job already does.

↳ **Fixed in 1.10.1.** The integration job seeds with the fake embedder, and the seed exits 1 unless
the fixture it leaves behind is `ready`, naming the ingestion error. A fixture an earlier run left
anything but `ready` (failed, or unfinished) is replaced rather than kept as "already holds", so a re-run with the provider fixed repairs
the demo. Run against a throwaway database: a bad key exits 1 with the provider's error, the next run
replaces the failed document and exits 0, and a third reports it present.

**Whether Preview should carry a real model key (needs a decision).** As configured, Preview had fake
embeddings, no `CHAT_PROVIDER` — which means the real chat model — and no API key. It could prove that a
build deploys, never that an answer works, and a question that cleared retrieval would have failed at
the model call. For this smoke test the real provider and a key were set on Preview, then removed. The
options:

- **A key of its own on Preview**, with its own quota so its use is visible and revocable apart from
  production's, behind Vercel's deployment protection. The release is smoke-tested before it reaches
  `main`: the only check that runs the real model before the tag rather than after it.
- **Fake throughout:** seed Preview's database with the fake embedder and set `CHAT_PROVIDER=fake`. Free
  and consistent; proves the plumbing, not the answers, and moves the real-model check to production
  after the tag.
- Not the configuration it had, which was neither: a fake half and a real half that cannot agree.

↳ **Done in 1.11.0.** Preview carries the dev key with real providers, behind Vercel's Standard
Protection and the app's unchanged caps ([ADR 060](decisions/060-a-real-model-on-preview.md)). Not a
key of its own: that needs a project of its own, entry below.

**A copied source list cannot tell same-page passages apart (low, for 1.10.0).** A five-marker answer
copied as `[1]`, `[2]` and `[3]` all reading "northwind-remote-work-handbook.pdf, page 1". They are
different passages; on screen a marker opens the one it means, and on paper nothing distinguishes them.
1.10.0 already reworks what the clipboard carries for invented markers, so a short quote per source
belongs in the same change.

↳ **Done in 1.10.0.** Each copied source carries the start of its passage, cut at a word near 60
characters: `[1] handbook.pdf, page 1 — “Reimbursement is paid through payroll.”`.

## A third way to decline, met on the live site, 15 October 2026

The 1.10.0 exit check asked the deployed demo three questions next to what its handbook covers, each
in a fresh conversation, and read what the page did with the markers.

| Question                                            | Reply opened                              | Links | Note | Copy                     |
| --------------------------------------------------- | ----------------------------------------- | ----- | ---- | ------------------------ |
| Can I get reimbursed for a gym membership?          | "The documents do not cover…" `[4]`       | 0     | yes  | the note, no source list |
| How much notice do I need to give for unpaid leave? | "The documents do not cover…" `[1][2][3]` | 0     | yes  | the note, no source list |
| What is the warranty on the company laptop?         | "The documents do not mention…" `[3]`     | 1     | no   | a source list            |

The third reply in full: _"The documents do not mention a warranty on the company laptop, but they do
state that equipment which fails within the three-year period is replaced rather than repaired [3]."_
A decline citing a relevant fact — the shape ADR 058 unlinks — in a wording the page does not
recognize, so its marker stayed a link. That is the case the public copy already discloses ("a
refusal worded in a way the page does not recognize still links them"), so nothing claims otherwise;
but the check's own bar, none of the three rendering a link, was not met.

**Not a reason to widen yet, by ADR 058's own rule.** A phrase joins the detector only if it has
opened a decline in a committed eval run and is a decline in every use. This one comes from a live
answer, not a committed run, and "do not mention" is less plainly a decline than "do not specify":
"The documents do not mention any fee for early termination [2]" reads as an answer about what the
documents say.

**What would settle it:**

- **Measure first.** Add questions shaped like this one — a policy topic the handbook touches without
  answering — to the refusal eval, so a committed run shows whether "do not mention" recurs, and
  decide by the rule.
- **Or tighten rule 7.** It already names "…do not contain information about…" as a failure, and
  naming the wanted form once moved the opener to 15 of 15. Naming "mention" too is a prompt change,
  so it needs the eval to show it moved something and changed nothing else.

↳ **Done in 1.11.0.** The first branch ran: the handbook's ten adjacent questions went into the
refusal eval, and "do not mention" opened 2 of the 90 replies in the committed run (#463), both on
the laptop warranty. It now unlinks like "cover" and "specify" (ADR 058's second amendment). The
"less plainly a decline" reasoning above applied equally to "specify", which was already on the list.
Rule 7 is unchanged.

## The seed waits out the shared pool, and two at once now clash, 16 October 2026

Found by the 1.10.1 release review, both in `lib/db/seed.mts`, neither from that release's fix.

**Every run waits about 20 seconds after its work is done (low, CI time).** The script opens and
closes its own single connection, but the fixture work goes through the `lib/db` singleton, whose
pool has `idle_timeout: 20` and is never closed, so the process lives until it idles out. CI shows a
20-second gap after each seed step, before 1.10.1 as well, about a minute per run across the three
seeds. Closing the shared client in the script's `finally` brought a no-op run from 21 seconds to
one, in the review's local test.

**Two seeds against one database now race (low, noisy rather than harmful).** Since 1.10.1 a fixture
that is not `ready` is replaced, so a second seed started while the first is still processing
deletes the first one's document: the first then logs an empty status and exits 1, and the second
finishes with one ready fixture. Before, the second run was a no-op. Only a second seed against the
same database can cause it, and the demo workspace is read-only to every actor.

## An answer the set expects wrongly, and hedged answers at low counts, 16 October 2026

Found reading the verbatim answers of the first `pnpm eval:answers` run (ADR 059).

**One `ANSWER_SET` expectation is wrong (low, the eval's own defect).** "How much notice do I give to
move out?" expects "two months", the landlord's notice. The fixture reads "The tenant gives one
month's notice ending on a rent payment date; the landlord gives two months'", and the question asks
what _I_ give, so every answer — one month — was right and scored ungrounded. It missed identically
at every count, so ADR 059's comparison stands. Fixing it means the expected value becomes "one
month", which also changes the local answer report's baseline (ADR 047 scored the same question);
re-run both when it changes, so neither compares across the fix. The golden set's retrieval entry
for the same question is unaffected: its quote sits in the sentence that holds both answers.

↳ **Fixed in 1.12.0** (#473). The question expects the tenant's month, and both answer reports were
re-run on it: `eval/answers.md` grounds 24 of 24 at every count, and `eval/local-answers.md` reads
15, 12 and 14 (ADR 047's amendment). The browser's report, `eval/local-markers.md`, is re-run by
hand.

↳ **Re-run on WebGPU, 22 October 2026:** 15 of 24 grounded, none cited, and every question as on the
CPU at three passages.

**A hedge on an answerable question reads as a decline (low, a cost of ADR 058).** With fewer
passages — three, or the oracle's one — Gemini sometimes opens a correct, cited answer in the
declining form: "The documents do not cover the total amount to be handed over at the start, though
they state that the deposit is five weeks' rent [1]." The page then unlinks the right marker and
shows the decline note. At eight passages this did not occur in the set, which is part of why eight
stays; at a lower count it would be a false refusal the reader sees. Worth watching whenever the
count or the prompt changes.

↳ **It happens at eight too, mid-conversation** (ADR 061). Half of the 18 replies the conversation
run read as a refusal hedge on the question asked rather than on an earlier one, the renewal
question among them three times.

## Repeats in one session are not independent, 18 October 2026

Found comparing the chunk-size run (`eval/answers-chunks.md`) with the passage-count run two days
earlier (`eval/answers.md`), which share one setting: 600 characters at eight passages.

**Three runs in a session agree more than two sessions do (low, the instrument).** Within a session
the runs mostly agree: 6 of 72 question-settings split 2–1 in the first report and 2 of 72 in the
second, read from the verbatim run headers. Yet "How fast is a non-emergency repair attended?", at
eight passages, was uncited in all three runs on 16 October and cited in all three on 18 October,
with the same code and settings. So `ANSWER_RUNS` measures variance within a session and not the
drift between sessions, which moved a verdict's only gain (ADR 059's amendment). When a comparison
turns on one or two questions, run the session again before reading it as an effect; two sessions of
one run each would say more than one session of three.

**The low-context hedges fall on the two vaguest questions.** The same two lose their citation at
three passages and at 400-character chunks. "How much warning do I need to give before it renews?"
names no "it", and the model reads it as the tenancy, which the fixtures never say renews, before
giving the support plan's 30 days. "How much do I have to hand over at the start?" can mean the
deposit alone or the deposit and the first month, since rent is paid in advance. With less text in
view the model names the gap before answering, which ADR 058 reads as a decline.

## Dev, Preview and production share one project's limits, 19 October 2026

Found deciding Preview's key (ADR 060). The dev and prod keys are both in one Google project, and
Gemini counts rate limits and usage per project, not per key. So the two keys separate only what can
be revoked: every paid eval run on the dev key (over 600 answers in 1.11.0), and now Preview, draws on
the limits production answers from. Nothing has failed at Tier 1.

**What would fix it (low, until a limit bites):** a second project, with billing, holding the dev key,
so local runs and Preview have limits and usage of their own and production's are its alone. The
trigger is a 429 in production, or an eval run large enough to be worth keeping off production's
limits.

## Two weak checks left as they are, from the 1.11.0 release review, 19 October 2026

**One adjacent question names the handbook only by "company" (low, the eval's own check).** "Does the
company pay toward home internet costs?" passes the test that each adjacent question names something
the handbook covers on that word alone, and "company" appears eight times in the handbook, so the
check would pass almost any question about the employer. The question stays as it was asked in both
committed runs: rewording it now would make the set no longer the one written blind, and the runs
show it is adjacent, since every reply named the covered topics beside it (equipment, software
licenses, co-working space). Reword it, and add "company" to the stopwords, when the set next changes
for another reason.

**`citesExpected` counts a citation of any chunk that overlaps the expected quote (low, latent).** At
the shipped size, chunk 8 begins inside the guest-stay quote and shares only "notification" with it,
so citing it alone would score as citing the answering passage. No committed run is affected. The
oracle now prefers a chunk holding the whole quote; the scorer would need the same rule, with an
overlap fallback for a quote that spans two chunks.

↳ **Fixed in 1.12.0** (#473). One rule, `isAnswering`, decides for each expected span against every
stored chunk: a chunk holding the whole quote, or one overlapping it when none does. The scorer, the
"answer retrieved" column and the oracle all read it. Its first version decided the fallback over
the retrieved chunks only, so chunk 8 retrieved alone still counted; that is in
`docs/code-review-notes.md`.

## A decline about the last question, met on the live site, 19 October 2026

The 1.11.0 exit check asked three `ANSWER_SET` questions in one conversation, in a signed-in
workspace holding the three eval fixtures, and one on the demo.

| Question                                           | Reply opened                                | Links | Note |
| -------------------------------------------------- | ------------------------------------------- | ----- | ---- |
| How much force does the press develop?             | "The press develops 90 kilonewtons" `[1]`   | 1     | no   |
| What is the cap on credits in a month?             | "The documents do not cover the press, …"   | 0     | yes  |
| How long does the deposit take to be protected?    | "The deposit is registered … 30 days" `[2]` | 1     | no   |
| What is the warranty on the company laptop? (demo) | "The documents do not cover a warranty …"   | 0     | yes  |

The second reply in full: _"The documents do not cover the press, but they cover support plans,
credits, escalation, data handling, and ending a support plan. The cap on credits in any calendar
month is 25% of the monthly fee [1]."_ The value and the citation are right. The opening declines
the _previous_ question, about the press, whose manual was not among the passages retrieved for this
one, so the page reads the reply as a decline, unlinks the right marker and says "This reply
declines the question".

**A complete answer read as a refusal (medium, a cost of ADR 058 no eval measures).** ADR 058 priced
partial answers losing their links. This is a full, correct answer losing its link because of an
earlier turn. Every eval asks each question in a fresh conversation, so no committed report can show
it, and how often it happens is unknown: once in the two follow-ups here.

**What would settle it:**

- **Measure first.** Ask the answer set in sequence within one conversation, the way a reader moves
  between topics, and count replies that open by declining an earlier question. That is the
  single-turn harness with a transcript, and it reads the same `markerVerdict` the page does.
- **Then choose a remedy by what it costs.** Rule 7 could say to decline only the current question,
  which is a prompt change and needs the eval to show it moved this and nothing else. Or the
  detector could look past an opening that declines something other than the question asked, which
  is no longer an exact match and would need its own rule to stay one.

The demo's laptop warranty opened "do not cover" this time, so it exercised the first opener, not
the third; it rendered no link, as the committed run predicts.

↳ **Measured in 1.12.0, and the remedy tried did not hold** (ADR 061, `eval/answers-conversation.md`).
The shipped prompt read a right answer as a refusal 19 times in 150 checkable replies, about one in
eight. The sentence added to rule 7 lost on six questions and gained on four, so rule 7 is
unchanged. Read reply by reply, the 18 shipped cases split evenly: nine decline the earlier question,
nine hedge on the question asked. The sentence left the first count at nine and raised the second
to nineteen.

**The demo meets it on its own starter questions (still medium).** The page shows the starters as
buttons only in an empty conversation, so a reader who types the second and third after clicking the
first is the one who meets it. Asked in that order, the third opened by declining the first two in
all three runs; in two of them it then answered correctly, and in the third it only declined.

↳ **Corrected by the 1.12.0 release review.** This was first rated high, as the path a stranger
clicks through, and said the third starter answered correctly in every run. One starter per
conversation is already what the page offers, so it is not a remedy.

**What would settle it next**, each measured with `pnpm eval:answers --conversation` against a rule
committed first. Both reach only the replies that decline an earlier question, half of what was
measured; the other half, hedging on the question asked, is the hedged-answers entry above.

- **Strip the stale markers from the history** before it reaches the model. It tests the second
  reading in ADR 061, and changes no wording the detector depends on.
- **A detector that compares the opening with the question asked.** An opening naming something the
  latest question does not ask about is a decline of something else. That is no longer an exact
  match, so ADR 058's rule for adding to the detector would need rewriting first.

## The 1.12.0 exit check, on the live site, 29 October 2026

Asked on citeseek.app after the release: the demo's starters as a guest, the second and third typed
after the first, then the 1.11.0 sequence and "why?" in a signed-in workspace holding the three eval
fixtures. Every reply behaved as `eval/answers-conversation.md` predicts, and the note showed the
release's new wording.

| Question                                                         | Reply opened                                                            | Links | Note |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- | ----- | ---- |
| How many days of annual leave do employees get? (demo)           | "Employees receive 28 days of annual leave plus public holidays" `[1]`  | 1     | no   |
| How many hours a day do I have to overlap with my team? (demo)   | "Employees are asked to overlap with their team…" `[3]`                 | 1     | no   |
| Can I put company documents in my personal cloud storage? (demo) | "The documents do not cover annual leave or daily overlap hours…" `[1]` | 0     | yes  |
| How much force does the press develop?                           | "The press develops 90 kilonewtons" `[1]`                               | 1     | no   |
| What is the cap on credits in a month?                           | "The cap on credits in any calendar month is 25%" `[1]`                 | 1     | no   |
| How long does the deposit take to be protected?                  | "The deposit is registered … within 30 days of receipt" `[1][2]`        | 2     | no   |
| why?                                                             | "The documents do not cover why the deposit is protected…" `[2]`        | 0     | yes  |

**The demo's third starter is the disclosed case.** It opened by declining the two questions it had
just answered, then answered correctly ("personal accounts may not be used for company work,
including cloud storage"), and the page unlinked the right marker. That is what the report shows in
every run, and in two of three runs it answers.

**The credit cap answered cleanly this time.** It is the reply that opened by declining the press in
the 1.11.0 exit check; the report's three runs of this sequence gave a decline that answered, a
plain decline and a clean answer, so this is the third of those.

**Both "why?" follow-ups were rewritten and shown, and both declined correctly**: the documents give
the 28 days and the 30 days but not the reasons. Those are refusals the page should unlink, and it
did.

## Three findings from planning 1.13.0, 10 November 2026

Found while planning the release that records each vector's model (ADR 062), and kept out of it.

**`.env.example` sets `DATABASE_URL_UNPOOLED=""` (low, it fails loudly).** Every `db:*` command, the
evals and the forced-plan test resolve the connection with `DATABASE_URL_UNPOOLED ?? DATABASE_URL`,
in ten places. `??` falls back only on `null` or `undefined`, so a verbatim copy of the file with
`DATABASE_URL` filled in throws "DATABASE_URL is not set" while it is set. The README's "leave the
first one unset" is right and the example contradicts it. The fix is one line, commenting it out in
`.env.example`, against ten call sites for `||`.

**Three comments give the wrong reason for the local store's width check (low, comments only).**
`lib/local/store.ts` (twice) and `store.test.ts` say cosine similarity over mismatched widths "returns
a number rather than an error". Local retrieval ranks with `cosineSimilarity` from
`lib/rag/vector.ts`, which throws on a length mismatch. The check still earns its place, since a
refusal when a vector is stored beats a crash on every later question, but the reason it states is
not what happens.

**A build-time check against stored data (parked, ADR 062's rejected option).** `db:check` could
count vectors the configured model did not write and fail the deploy, which would have stopped 1.9.1
at the build. Not taken, because it lets a data condition fail unrelated deploys, and a mismatch is
now refused by name and logged the first time anyone asks a question. The trigger is a mismatch that
reached readers despite the panel.

## What the 1.13.0 reviews parked, 11 November 2026

Two reviews ran before the 1.13.0 tag, one of the release and one of the application as shipped.
What they found in the release's own work was fixed before the tag (#520 to #526). These were not,
and each says why. First the release review's:

~~**CI does not run on pushes to `develop` (medium, process).**~~ `ci.yml` runs on pull requests
and on `main`, so a merged combination is tested only as the base of the next pull request. #500,
#501 and #512 merged within 19 seconds and were first tested together by the PR that followed.
Either `push: branches: [develop]`, one run per merge, or "require branches to be up to date", a
rebase per PR, which would have serialized those three. The trigger is the next batch of Dependabot
merges.

↳ **Done, 23 November 2026,** the first way, after #538 and #539 merged: `ci.yml` runs on every push
to `develop`. In a burst of merges the newest run tests the combined tree, and the superseded runs
show as cancelled.

**The conversation harness does not go through `parseMessages` (low, holds today).**
`scripts/eval-answers.mts` builds its history from text and data parts and calls
`convertToModelMessages` itself. That matches what the route sends since #506 by coincidence, not
construction, against the 1.7.1 rule that a harness imports what ships. Before the next
conversation run.

**Floors keyed by model id (low, has a trigger).** ADR 062 records why `MAX_DISTANCE_BY_PROVIDER`
stays: a successor model under `google` would inherit 0.40, but the change that pins one needs its
own `eval:retrieval` run anyway. Keyed by `EmbeddingModelId`, a model with no floor would not
compile. The trigger is that change.

**`db:reembed --check` and `--relabel` (low, release ergonomics).** Closing the window between
migrating and deploying means reading the report and, if it lists unlabeled rows, running `0011`'s
`UPDATE` by hand. `--check` would exit 1 when the report finds anything, and `--relabel` would run
the classifier again for unlabeled rows only, so the release step becomes one command. Worth it
when a backfill next reopens the window.

**A searchable count per document (low, ADR 062 accepts the gap).** A partly unreadable workspace
lists every `ready` document in its refusal panel. `listDocuments` could count chunks holding the
configured model's vectors beside the embedded count, so a row can say it is not searchable yet and
the panel can leave it out. The trigger is a change of model while readers are present.

**The operator line, rate-gated and checked (low).** A mismatched deployment logs `Unreadable
embeddings:` once per refused question. A named helper could gate it with `atMostEvery`, and a
repository test asserting no other server-side `console` call under `app/` and `lib/` would turn
"never written to logs" from a habit into a check.

**`.env.example`, three more lines (low, comments only).** Beside the `DATABASE_URL_UNPOOLED` entry
above: the `AUTH_URL` note says `trustHost` is off in production, which `auth.ts` has not done since
the 6 August outage; the embeddings heading still says "free tier", which ADR 025 ended; and
`USAGE_LIMITS` and `PLAN_LIMITS` appear neither in the list nor under "Deliberately absent". One pass,
with the entry above.

Then the application review's, of code this release did not touch:

**A failed document shows the raw error (medium, reader-facing).** `markFailed` stores the
exception's message, so a reader can meet an environment variable's name or a provider's quota text
under a filename, beside a Retry that cannot help. Ingestion needs what the chat route already has:
a few reasons written for readers, chosen by error class, with Retry offered only where it can work.

**A failed delete or retry says nothing (medium, an unhappy path).** `remove` in
`workspace-shell.tsx` never reads the response, and a rejected `fetch` there or in `retry` goes
unhandled. Every other async surface on the page has an error state.

**Guest limits key on a whole IPv6 address (low, the global cap bounds it).** A residential /64 lets
a script rotate addresses past the per-address minute and day caps, and past the sign-in link
throttle, which spends money per send. Truncating IPv6 to its /64 before hashing closes it.

**Usage is recorded after the turn is stored (low).** In `onFinish`, `recordUsage` runs after
`persist`, so a failed write skips the meter, which is written never to throw for exactly that
reason. One way `appendMessages` fails is its own race: two turns finishing together on one
conversation compute the same position. Record usage first, and take the position inside the insert.

↳ **Done:** 1.16.6 reads the position under a lock, and since 29 December 2026 a failed save no
longer throws, so the meter runs.

**Copy (low).** "1 passages · 1 pages" has no singular; the per-caller limit says "the demo" inside a
reader's own workspace; the usage page writes "211 of 500k", one figure exact and one rounded.

**Comments that stopped being true (low, comments only).** `proxy.ts`, `lib/auth/cookies.ts` and
`lib/usage/enforce.ts` say the proxy runs on the Edge runtime, which Next 16's `proxy` does not; the
decisions stand on their other reasons. `lib/limits/config.ts` says `PLAN_LIMITS=off` is how
Playwright opts out, and nothing sets it. `lib/rag/chunking.ts` puts 600 passages between 266,609 and
300,102 characters; two Markdown-to-PDF shapes reach 600 at about 248,000.

**What the mutation score covers (low, a decision to write down).** `lib/ai/fake-embedder.ts` holds
42 of the 107 survivors, mostly stopwords. `fake-chat-model.ts` is excluded as a test double, and
excluding this one too would make the score describe the product. Separately, `lib/ai/rewrite.ts`,
on the answer path, scores 80.52%.

## Parked while publishing the speed figures, 15 November 2026

**`perf:ttft` cannot tell a busy client from a slow server (low).** A run from a saturated machine
read 608 ms and 1.17 s, about 80 ms over the idle re-run on both figures, with the project's own
test suite running beside it, and only the operator saying so caught it. The script could sample
its own event-loop delay with
`perf_hooks.monitorEventLoopDelay` and print it in the report, so a starved client shows in the file
it publishes; a congested network still would not. Worth doing before the next published run.

## What the 1.14.0 release review parked, 27 November 2026

The release review of 1.14.0 found nothing blocking. Its should-fix, a delete or retry refused after
a session ended, and the zero shown as "0.0k", were fixed before the tag. These were not:

**A cited sentence broken across lines is quoted in half.** `claimAt` segments the raw markdown, and
a line feed ends a sentence there, while the page renders a single newline as a space. It also keeps
a link's markdown, backticks and a heading's `#`. The fix: segment a same-length copy in which a
single newline not followed by list or heading syntax is a space, and strip links, backticks and
heading marks in `plainText`. The model seldom hard-wraps prose, which is why it waited.

↳ **Done in 1.15.0.** `claimAt` segments a copy in which a soft line break is a space, keeping
the breaks around a heading, before a list item and at a blank line, and `plainText` drops a
link's markdown, backticks and heading marks.

**Two highlight tests can no longer fail because of the unwrap.** "Reassembles into exactly the
original document" and "highlights exactly what the chunker recorded" use inputs with no single
newline before a lowercase letter. Run the second on the extracted handbook, and assert
`cited === unwrapForDisplay(chunk.content)` and that `matchesQuote` still holds.

↳ **Done in 1.15.0.** The reassembly test now joins a soft break, and the end-to-end test runs on
the demo handbook's PDF, asserting both.

**Every citation chip re-renders on every streamed token**, because the citation context's value now
includes the answer's text, which only a click reads. A ref, or a stable `getText` in the context,
restores 1.13's behavior. Not measured.

**Ideas from the same review**, each small: name the document in the action notice ("scan.pdf is
still here"); give Retry its document's name, as Delete already has; announce the cited sentence
when the panel opens, by folding it into the description; clamp a long claim on a phone so the
passage stays first; a larger "Why" target on touch screens; and one sign-in offer per screen on the
demo after a refusal.

↳ **Done in 1.15.0: announcing the cited sentence when the panel opens.** The dialog is described
by the "Cited as" line, then the sentence.

**Known and accepted:** the embedding-phase wrapper labels a database error raised inside that phase
as `embedding_unavailable`, whose copy hedges with "usually"; and the unwrap joins a lowercase list
written one item per line without bullets.

## The landing page's footer can jump on a phone, 29 November 2026

Found by the 1.14.1 measurement of the landing frames (ADR 057's amendment). Two of twenty mobile
Lighthouse runs against local production builds, one on each build and so not the frames, scored CLS
0.44, and both name the footer. The landing page awaits the session (`getActor()`) inside
`app/(marketing)/loading.tsx`, whose skeleton is a heading, a line and two buttons. When the session
is slow, the shell streams with that skeleton and the footer paints under it, inside a phone's first
screen; the page arriving pushes it down. One of the two runs was the first request to a cold server;
the other fetched 12.1 KiB more than the runs around it.

It is ADR 045's guest-workspace finding on a route that ADR did not measure: a skeleton shorter than
its page shifts only where the page is short enough for the footer to show, and this skeleton is. The
earlier entry's "locally the Suspense boundary resolves before first paint" holds on a warm server,
which is most runs and not all.

**What would close it:** a skeleton as tall as the hero, or measuring whether this boundary earns its
place, as ADR 045 did for the workspace's. Either is judged on a deployed Lighthouse run, the guard
the earlier entry names, because a warm local server shows the shift rarely.

↳ **Fixed in 1.14.1, and the cause above is wrong: it is paint timing, not a slow session.** The
release review fetched five responses from a warm local server, each under 20 ms, and every one
carries the skeleton and the footer, with the page in a hidden block that React's `$RC(` script
swaps in at the end. So the footer jumps whenever the browser paints before that script runs, at
any session speed, and on desktop sizes as much as on phones: with the CPU slowed 4×, 7 of 15 loads
shifted at 1280×900 and at 1024×768, worst CLS 0.24 and 0.28. The skeleton is now at least a screen
tall (`min-h-dvh`), so the swap moves the footer from one place below the first screen to another:
0 of 15 at each size in the same comparison, and 0 of 15 again here with the CPU slowed 6×, against
4 and 5 of 15 before. Still open: whether the boundary earns its place. The hero's heading, the
largest paint in every run, sits in the hidden block until the swap, so removing the boundary might
bring the largest paint forward. Not measured.

## What the 1.14.1 release review parked, 29 November 2026

The release review of 1.14.1 found nothing blocking. Its one item for before the tag, the footer
jump above, went in with two captions and a test for the frame's breakpoint. These did not:

**Every landing frame shows the known mid-sentence break.** "…the payroll cut-off, which is the" /
"18th of each month…" is the case this file leaves open, a line that continues with a digit, and
every visitor to the landing page now meets it. The highlight also starts mid-sentence, because the
passage does. Cheapest first: reshoot with a question whose passages have no line continuing with a
digit or a currency sign (the hotel question's hold both known cases); or write the rule, joining a
break before a digit or a currency sign when the previous line ends mid-sentence and the next is not
list syntax, which the golden heading test guards and which changes on purpose the test that keeps
"£150 a night" after "2. Two"; or keep it, as an honest picture of the product.

**The light and dark frames quote different sentences**, because each palette's pass asks the
question again and the model words its answer differently. At the next reshoot: one context per
pixel density with the theme cookie set to `system`, switching palettes with
`page.emulateMedia({ colorScheme })`, since the `system` theme leaves the palette to
`prefers-color-scheme` (`lib/theme/theme.ts`). That also halves the questions, at the cost of the
header's theme switch showing System in the README shots.

↳ **Done, 13 December 2026, as described.** `pnpm demo:shots` asks once per pixel density and flips
the palette in place, waiting out the transitions the flip starts, so each light and dark pair
quotes one answer, from two questions instead of four.

**Ideas from the same review:** center the desktop frame between 640 and 1023px, where it is 576px
wide in a column of almost 1000; end the clip between two lines, or fade it, so the bottom line is
not sliced; shoot the phone frame at 3× for the phones that are; and let the figure link to `/demo`,
since its close button and highlight look tappable.

↳ **Declined, 1 December 2026: centering the desktop frame between 640 and 1023px.** Previewed at
768 and 900px. Left-aligned, the frame shares its left edge with the heading, its caption and the
first step, and at 900px it ends within 8px of the third step's column. Centered, it lines up with
nothing, and at 768px it sits about 70px in from the heading, which reads as a misalignment rather
than a choice.

## What the 1.14.2 release review left for later, 1 December 2026

**The Stryker minimatch override has an exit.** `"@stryker-mutator/core>minimatch"` exists because
Stryker 10.1.1, still its latest release, pins minimatch `~10.2.4`. When a Stryker release allows
11.0.1 or later, delete the override; the minimatch lockfile test still fails if an affected copy
comes back.

↳ **Not yet, 22 December 2026.** Stryker 10.2.0 still pins `~10.2.4`, so the override stays.

**`measure-lighthouse.mts` quotes its own arguments for a Windows shell**, the escaping cross-spawn
7.1.0 just replaced. It is safe while its inputs are this server's `/demo` redirect and temporary
paths. If it ever takes a URL from elsewhere, reject `"`, `%`, `!` and line breaks in it, or run
Lighthouse's CLI with `node` instead of `npx.cmd`.

## The closest sentence needs a quote per claim, 4 December 2026

**ADR 065 declined the bold closest sentence on a yardstick that judged most of its pairs against
the wrong quote.** Every claim citing the answering passage formed a pair, and the golden quote
marks only the answer, so each of the 15 misses at eight passages was a claim about another fact in
that passage, with the sentence carrying it picked (9) or one of the two it joins (6). Measuring it
again means pairs only for claims that state the answer (`grounds` on the claim's text), or a quote
per claim in the golden set, and a rule committed before that run.

**A bold sentence can only be as whole as its passage.** ADR 008's overlap starts a passage at a
word, not a sentence, so the pick there is half a sentence: in the 7 December live check, citation
`[1]` for the four-hour overlap began "team for at least four hours per day".

**Revisit if** the whole-passage highlight proves hard to use: a reader who cannot find the line in
a long passage.

↳ **Measured again by the cheaper route, 8 December 2026.** ADR 066 judged on the quote only the
claims that state the answer, and the rest by their figures: 73 of 73 and 68 of 69 at eight
passages, which passes its rule. The quote per claim stays unneeded.

↳ **9 December 2026: the common-word flag misses a rare common word.** The E2E's fake reply is
bolded on "this" alone, which one sentence of its passage holds, so the flag reads it as a real
pick. `eval/support.md` now counts the claims judged by neither yardstick, which catches such a
bold. **Revisit if** the next run's count is a large share of its claims: a flag on content words
rather than on how many sentences hold a word.

## Three gaps in the scoring tests, 4 December 2026

A one-off mutation run over `eval/scoring.ts`, which `pnpm test:mutation` does not cover, left seven
survivors, all in code older than 1.15.0. **The test named "ignores case" does not test case**: it
finds "ISO VG 46" in "USE ISO VG 46 OIL", upper case on both sides, so dropping the `i` flag passes.
**No wanted string holds a regex character**, so `quoted` could stop escaping and every test would
pass; "3.5" against "3x5" would fail. **`cites` is not pinned at either end or past nine**: no test
uses `[1]`, the last marker, or a two-digit one. The other two survivors widen `bounded`'s edge
tests to any word character, which differs only for a want such as "£180" glued to a letter.

**Revisit if** `eval/scoring.ts` changes again, or before the next paid run that scores with it.

↳ **Closed, 7 December 2026, before that run.** "Ignores case" now looks for lower case in upper,
"3.5" must not match "3x5", `cites` is pinned at `[1]` and at `[10]` against nine and ten passages,
and `bounded` keeps a symbol edge unguarded ("$180" in "US$180", "5%" in "5%p.a."). The same one-off
run killed all 54 mutants.

## What the 1.15.0 release review parked, 6 December 2026

The release review of 1.15.0 found nothing blocking. Its should-fix, `claimAt` joining a table or a
blockquote into one claim, was fixed before the tag. These were not:

**An image link at a sentence's start breaks its claim**, on 1.14.2 as on 1.15.0. The segmenter
ends a sentence at the `!` of `![`, so the `[` goes with the sentence before and the link pattern
never sees one: "Receipt rules](https://example.com/r.png) Receipts are required." Images are
unlikely in answers written from text passages. If one appears, neutralize the `!` of `![`, one
character for one, before segmenting.

**A claim keeps a table's pipes and a quote's `>`**, as on 1.14.2: "| Hotel | £180 a night |".
`plainText` could reduce a row to its cells and drop a leading `> `, once a format for a row of more
than two cells is chosen.

↳ **Kept, 6 December 2026: ADR 065's status reads "decided"**, as ADR 061's does for a candidate a
measured run declined; 063 and 064 say "accepted" for decisions no run decided.

## What the 1.16.6 reviews parked, 22 December 2026

The reviews of 1.16.6 found these beside what it fixes. All are older than the release.

**Other controls still lose the keyboard's place**, each because it goes, or is disabled, as it is
used: deleting an exchange or a conversation, renaming a conversation, editing a question, "New
conversation", Stop, Retry on a failed answer, Dismiss on a refused file, a starter question, the
answer that fills a conversation, the model download in local mode, and "Delete my account" when
the server refuses.

**A refused question whose save fails is logged with its text.** That save runs in the route itself,
and Next prints the failed insert with its parameters, while the privacy page says that message
bodies are never written to logs. 1.16.6 removed the usual cause, two turns saved at once. Deleting
the conversation while the question is on its way still does it.

↳ **Done, 29 December 2026:** a turn that cannot be saved is logged once, with the conversation's id
and Postgres's code. The reader of a refusal still gets an error, with Retry.

**An answer that cannot be saved disappears without a trace.** The AI SDK swallows an error thrown
in the route's `onFinish`: the reader sees a finished answer that is gone after a reload, and the
log says nothing. Deleting a conversation while its answer streams does it. Log the failure, with
ids and never the text.

↳ **Half done, 29 December 2026:** it is logged, and its tokens are counted. The reader is still not
told, and a conversation's first answer leaves the page as soon as it ends, because the page takes a
finished stream for a saved turn. The stream would have to carry the news.

**An edit reaches what was asked after it.** If a newer question is stored before the edit is
confirmed, the server deletes it with the rest, and the page shows it until a reload. Editing an
earlier question while a later answer streams leaves that answer without its question.

↳ **The second part is done while the page shows the answer arriving, 30 December 2026:** no question
can be edited there until it is in. What is left is an answer that the page is not following: one that
was stopped, cut off by a lost connection, left by a reload or by opening another conversation, or
asked in another tab. The server still finishes and stores it, so it comes back after an edit of an
earlier question. A stopped question cannot itself be edited until it has been stored. A conversation
could record when it was last cut back, and not store a turn asked before that.

**Back pressed while a delete is still on its way lists the document** until the workspace is opened
again.

**"New conversation" closes the source panel.** Its action redirects, which rebuilds the shell. ADR
041 says that the panel stays open across a change of conversation, and that holds only for links.

**Deleting an account fails if a conversation is created in another tab at that moment.** One locks
the workspace and then the user, the other the reverse, and Postgres ends the delete. The route
signs the reader out first, so they are signed out of an account that is still there. An upload does
not do it.

↳ **Done, 29 December 2026:** whatever locks a workspace now locks it before anything else, the
delete included (ADR 068). A workspace's first question could do it too, and so did an upload, once
its passages were being saved.

**A delete can fail while a document's passages are being embedded**, whether of the document or of
the account (found 29 December 2026, by the review of the fix above). Each batch is one `UPDATE`, and
it can lock the passages in another order than the cascade does. With batches back to back, 16 of 440
deletes of a document and 35 of 455 of an account ended in a deadlock. With a model to wait for
between batches it should be rarer. With the document locked `for key share` before the `UPDATE`, as
an answer does it, none of 550 did.

↳ **Done, 29 December 2026:** each batch now locks its document first (ADR 068).

**The hourly clean-ups can deadlock with an account's delete, in theory** (found 29 December 2026, by
the same review). Old usage records and expired sign-in links go in one `DELETE` each, and the
account's delete removes some of the same rows with its own. Two such statements can lock the rows in
different orders. It takes an account deleted during a clean-up, with two or more rows that expired
since the last one.

**The account page deletes whoever is signed in, not whoever it shows** (found 30 December 2026, by
the review of its dialog). Open the page with one account, sign in to another in a second tab, and
delete in the first. The second account is gone, and the one on the page is still there. It takes
two accounts in one browser, but nothing brings the lost one back. The page should send the account
it was made for, and the route refuse any other.

↳ **Done, 30 December 2026:** the path names the account, as other routes' paths name what they
change, and the route refuses any but the one signed in.

**"Add Google" adds it to whoever is signed in, not whoever the page shows** (found 30 December
2026, by the review of that fix; read in the code, not run). The same two tabs, and the second
account gets the sign-in method that was meant for the first. Nothing unlinks a provider, so the way
back is to delete that account.
`linkProviderAction` should be sent the account too, and return to `/account` for any other.
"Continue with Google" does it as well, if somebody has signed in from another tab since the sign-in
page was opened: a Google account that CiteSeek does not know is added to theirs. That action should
look for a session first. Neither check covers the time spent on Google's own page, because Auth.js
adds the method to whoever is signed in when the provider answers.

↳ **Done, 30 December 2026:** the accounts are compared when the provider answers, just before Auth.js
adds anything, so the time on its page is covered (ADR 051). It was wider than this entry says:
signing out in that time turned "Add" into a new account.

**A sign-in that takes more than 15 minutes is called a problem on our side** (found 30 December 2026,
while testing that fix). The cookie that ties a provider's answer to the browser lasts 15 minutes, and
another sign-in with a provider replaces it. Without it the reader is told "Sign-in is not configured
correctly. This is a problem on our side." Trying again works, and nothing says so. Auth.js reports
the missing cookie as `Configuration`, so the words for that code have to cover both.

**A database that cannot be reached reads as being signed out** (found 30 December 2026, by the same
review). Auth.js logs the failed session query and answers with no session, so `getActor()` returns
null, and the account page sends its reader to sign in instead of saying that something is wrong. A
reader with a guest cookie gets the guest's page. The cookie still works once the database is back.

**An answer that ends after its account was deleted can leave a usage record** (found 30 December
2026, by the same review). Only in the demo: in the reader's own workspace the foreign key refuses
the row. It holds token counts, the old account's id and a hash of the IP address, for up to 30
days, and the privacy page says that every usage record goes. `recordUsage` could store a signed-in
reader's row only while the user exists.

**Focus cannot be seen in Windows contrast themes** on the header's links, the theme buttons, the
upload area and a document's row. It is drawn as a shadow, with `outline-none`, and forced colors
drop shadows. Tailwind's `outline-hidden` keeps an outline there.

**Retry can say that nothing was retried when only the reply was lost.** Delete asks the list
before it claims anything; Retry does not. And of two retries at once, the first to finish frees
the other's button, because the shell remembers one busy document.

**A new account's header can lack "Usage" until its first answer**, since 1.16.6, when its first
page is the landing page. Prefetching the header's link used to create the workspace, so the header
was drawn with it. Opening `/w` with a document request would draw it again.

**In local mode the source panel can say that a passage is gone while Copy still quotes it**, since
1.16.6, when another tab has deleted everything. The panel would have to tell the chat, as the
workspace's does.

**Two tests are weaker than they look.** "lets three documents be deleted at once" notices a
missing lock in about half of its runs. "survives the stream ending" fails if its selection is made
at the instant React commits an update, which a reader can meet too.

**A file name holding a NUL character makes its upload answer 500**, and the log prints the name.
File systems do not allow one, so only a hand-made request can send it. An upload overtaken by its
own account's deletion ends the same way, because its workspace is gone.
