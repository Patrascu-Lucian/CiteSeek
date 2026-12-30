# Code review notes

Review evidence: what generated or scaffolded code got wrong, what the fix was, and the
lesson worth keeping. One entry per correction, newest last. Source material for
"How I review AI-generated code as a senior engineer."

---

## Milestone 0 — scaffold

### `create-next-app` output was a starting point, not a result

- **Issue**: `app/page.tsx` was the default Next.js splash and `layout.tsx` carried
  `title: "Create Next App"`.
- **Fix**: replaced with a real landing page and proper metadata, restructured under
  `app/(marketing)/`.
- **Lesson**: scaffolder defaults are visible to anyone who opens the repo. A generator
  gets you a compiling project, not a finished one — the gap between those two is the
  part worth reviewing.

### shadcn's `init` installed its own CLI into `dependencies`

- **Issue**: `shadcn@4.15.0` added itself as a runtime dependency during init.
- **Fix**: moved to `devDependencies`.
- **Lesson**: tools that modify `package.json` need their diff read, not assumed. A
  build-time CLI in the production dependency graph ships bytes to users for nothing.

### `vite-tsconfig-paths` was redundant under Vitest 4

- **Issue**: the plugin was added out of habit — it is what most tutorials still show —
  and Vitest warned on startup that Vite now resolves `tsconfig` paths natively.
- **Fix**: dropped the dependency, set `resolve.tsconfigPaths: true`.
- **Lesson**: read startup warnings. Ecosystem advice ages badly, and a dependency that
  duplicates a built-in is a second place for the `@/*` alias to drift out of sync.

### ESLint 10 was incompatible with the Next.js config

- **Issue**: `pnpm lint` crashed with
  `TypeError: ... contextOrFilename.getFilename is not a function`. `eslint-config-next`
  declares `eslint: ">=9.0.0"`, but depends on `eslint-plugin-react`, whose latest release
  peers at `^9.7` and still calls the `context.getFilename()` that ESLint 10 removed.
- **Fix**: pinned `eslint@9.39.5`. Recorded in
  [`decisions/001-pin-typescript-5-and-eslint-9.md`](decisions/001-pin-typescript-5-and-eslint-9.md).
- **Lesson**: a package being on `latest` says nothing about whether its plugin ecosystem
  can consume it, and a direct dependency's peer range can be more optimistic than its own
  transitive deps allow. Check `peerDependencies` before upgrading a major.

### Unused import survived because lint had not run yet

- **Issue**: the landing page imported `CardContent` without using it.
- **Fix**: removed on review, before the first lint run existed.
- **Lesson**: the argument for wiring CI in the same slice as the first component rather
  than afterward — a gate that does not exist yet catches nothing.

### Default embedding dimension would have been silently unindexable

- **Issue**: Gemini's embedding model outputs 3,072 dimensions by default; pgvector's
  HNSW and IVFFlat indexes cap the `vector` type at 2,000. The column would have created,
  migrated and seeded without complaint, then fallen back to a sequential scan on every
  retrieval query.
- **Fix**: set the dimension to 768 before writing the schema. Recorded in
  [`decisions/002-embedding-model-and-dimension.md`](decisions/002-embedding-model-and-dimension.md).
- **Lesson**: the dangerous defaults are the ones that fail quietly and late. Worth
  checking a limit before the schema is written rather than after documents are ingested
  against it.

### A production 500 from a migration that was never applied there

- **Issue**: uploads on production returned a 500 with no body while the workspace page rendered
  normally. The code was identical to what worked locally; the _database_ was not. Migration
  0001 added `content_text` and `page_spans`, and had only ever been run against the dev
  branch. The split in symptoms was the diagnosis: `listDocuments` names its columns
  explicitly and kept working, while `createQueuedDocument` used a bare `.returning()` —
  which makes Drizzle emit `RETURNING` for every column the schema declares, including the
  two that did not exist.
- **Fix**: applied 0001 to production, then changed the insert to return an explicit column
  list so it asks only for what it reads.
- **Lesson**: two separate failures, and the second is the more useful one. Forgetting to
  migrate production is a process gap, logged in the backlog. But the bare `.returning()` is
  what turned a missing column nobody read into a total failure of the upload path — asking
  for more than you need converts unrelated schema drift into an outage. The give-away was
  that one query survived and the other did not, which pointed at the column lists rather
  than at the connection.

### An uploaded file sat at "Queued" until the page was reloaded

- **Issue**: found by using the app, not by any test. `DocumentList` seeded itself with
  `useState(initialDocuments)`, which captures the first value and ignores every later one.
  The upload control called `router.refresh()`, the server re-rendered with the new
  document — and the list never saw it. On an empty workspace this was doubly hidden: with
  no documents, the "is anything in flight?" check was false, so polling never started
  either. Nothing short of a manual reload could correct it.
- **Fix**: the first attempt was a `useEffect` syncing the prop into state. Two signals said
  that was the wrong shape — React's lint rule flags `setState` inside an effect as a
  cascading-render risk, and two tests broke. So the state was **lifted** instead: a new
  `DocumentsPanel` owns the documents, and the dropzone and list became children. The list
  is now presentational and owns no data at all.
- **Lesson**: copying a prop into state is a bug waiting for a second render, and the
  instinct to patch it with an effect keeps the bug and adds a render loop. Lifting removed
  the whole category rather than the instance. Two smaller notes: the dropzone now _awaits_
  the parent's refresh before clearing its row, so an uploaded file is never briefly
  displayed nowhere; and the tests that broke were asserting an intermediate state that the
  correct design does not keep — they were rewritten to assert the handoff itself, with a
  promise held open to observe both sides of it.

### A correlated subquery silently compared a table to itself

- **Issue**: `listDocuments` computed embedded-chunk progress with a correlated subquery
  inside a Drizzle `sql` template. Drizzle emits column references **unqualified** in that
  context, so
  `WHERE ${chunks.documentId} = ${documents.id}` rendered as `WHERE "document_id" = "id"` —
  and inside `FROM "chunks"` both names resolve to chunks' own columns. It compared a
  chunk's foreign key to its own primary key, matched nothing, and returned 0 for every
  document forever.
- **Fix**: replaced it with a `LEFT JOIN` plus `count(chunks.embedding)` and `GROUP BY`.
  Drizzle qualifies every reference in a join because it has no choice. Confirmed by
  dumping `.toSQL()` rather than inferring from behavior.
- **Lesson**: the more uncomfortable half is the test. The suite asserted
  `embeddedChunkCount` was **0** before embedding anything — and it passed, for entirely
  the wrong reason. A test whose expected value coincides with a broken implementation's
  output provides no signal at all. The fix was to assert two documents in one workspace
  with _different_ counts, which no single wrong number can satisfy. Worth applying that
  test generally: prefer assertions that a plausible bug cannot accidentally satisfy.

### A literal NUL byte made git treat a test file as binary

- **Issue**: CI failed `pnpm format:check` on `lib/rag/normalize.test.ts` while the same
  command passed locally. The file had CRLF line endings despite `.gitattributes` setting
  `* text=auto eol=lf`. Root cause was three characters: the test asserted NUL stripping and
  the tooling had embedded a **literal NUL byte** in the string rather than writing `\0`. A NUL
  trips git's binary heuristic, binary files are exempt from line-ending normalization, so Windows
  CRLF was committed verbatim — and Prettier, which expects LF, rejected it on the Linux
  runner.
- **Fix**: rewrote the control characters as escape sequences (`\0`, ` `) in both the
  test and the character class in `normalize.ts`. The file became pure ASCII, git
  reclassified it as text, and normalization applied. Added `tests/repo-hygiene.test.ts`,
  which fails if any tracked non-binary file contains a NUL or a CR — verified by staging a
  deliberate offender and watching both assertions fire.
- **Lesson**: the symptom (a formatting error) was several steps removed from the cause (an
  invisible byte in a string literal), and the feedback loop was the worst kind — green
  locally, red in CI, one push per attempt. Control characters in source should always be
  escape sequences: a raw NUL or non-breaking space is invisible in a diff and unreviewable,
  which is exactly why nobody spots it. Worth noting the guard test was added not because the
  bug was hard to fix, but because it was hard to _find_.

### Sign-in worked but led nowhere: no workspace was ever created

- **Issue**: caught by manual testing on the deployed site, not by any test. Auth.js's
  adapter creates a `users` row and nothing else, and nothing in the codebase created a
  workspace to go with it. A signed-in account therefore owned nothing, and `/sign-in`
  redirected signed-in users to `/` — where the only call to action pointed back at
  `/sign-in`. Clicking "Get started" looked like a dead button.
- **Fix**: `getOrCreatePersonalWorkspace` (idempotent, so it also backfills accounts created
  before it existed), called from Auth.js's `createUser` event and again from a new `/w`
  entry point. `/sign-in` now redirects to `/w` rather than `/`.
- **Lesson**: every automated test passed. The unit tests covered the authorization rule,
  the integration tests covered the schema, and the E2E suite covered guest mode — which
  needs no user account and so never exercised this path. The milestone's own exit criterion
  was "sign in, see an empty workspace", and it had been declared met on the strength of a
  green pipeline. Worth remembering that a suite proves the paths it covers and says nothing
  about the one nobody wrote.

### Middleware imported `node:crypto` and 500'd every protected route

- **Issue**: `middleware.ts` imported `GUEST_COOKIE_NAME` from `lib/auth/guest.ts`. That
  module also imports `node:crypto` to sign tokens — and middleware runs on the Edge
  runtime, which has no Node built-ins. Every request to `/w/*` returned
  `500 Failed to load external module node:crypto` instead of redirecting. The build
  passed; only running the server revealed it.
- **Fix**: split the constants into `lib/auth/cookies.ts`, which imports nothing. Middleware
  imports from there; `guest.ts` re-exports for callers that want both.
- **Lesson**: a single named import drags its module's entire import graph into the bundle,
  and Edge/Node runtime boundaries make that a runtime failure rather than a compile error.
  Worth checking what a module _transitively_ pulls in before importing it into middleware.
  Also: `pnpm build` succeeding says nothing about whether the server runs.

### `CardTitle` renders a `<div>`, so pages had no heading at all

- **Issue**: an E2E test looking for `getByRole("heading", …)` on the sign-in page found
  nothing. Not a test bug — shadcn's `CardTitle` renders a styled `<div>`. Every page built
  around a card (sign-in, workspace-denied, demo-unavailable, the error boundary) had **no
  `<h1>` in the accessibility tree**, so a screen-reader user navigating by heading would
  find the page empty of structure.
- **Fix**: added `asChild` support to `CardTitle` via Radix `Slot`, then had each page pass
  its own `<h1>`. Fixing the primitive rather than the four call sites means the next card
  is correct by default.
- **Lesson**: the bug was only visible because the test queried the accessibility tree
  instead of a CSS selector. A `getByTestId` or class-based locator would have passed
  happily against a heading that no assistive technology could see — which is the argument
  for role-based locators as a design constraint, not just a style preference.

### The guest cookie's signature protected nothing

- **Issue**: `accessToWorkspace` returned `"read"` for the demo workspace unconditionally,
  including for a `null` actor. So a forged guest cookie granted exactly what having no
  cookie granted, and the HMAC verification had no observable effect. Found because an E2E
  test asserting "a tampered cookie is rejected" failed — the app cheerfully rendered the
  demo.
- **Fix**: `accessToWorkspace` now denies anonymous requests outright. An invalid or expired
  token resolves to `null` and is refused, which is also what Milestone 3's per-guest rate
  limiting will need.
- **Lesson**: a security mechanism that nothing depends on is decoration. The test was worth
  writing precisely because it asked "what does this actually prevent?" and the honest
  answer was "nothing yet". Recorded in
  [`decisions/005-guest-sessions-outside-auth-js.md`](decisions/005-guest-sessions-outside-auth-js.md).

### Asserting on error message text instead of SQLSTATE codes

- **Issue**: the first draft of the database integration tests asserted failures with
  `.rejects.toThrow(/unique/i)` and similar. Four of eight tests failed — not because the
  constraints were missing, but because Drizzle wraps driver errors in its own
  `"Failed query: insert into ..."` message, so the Postgres detail never appeared in
  `error.message`.
- **Fix**: unwrapped `error.cause` and asserted on the SQLSTATE code instead — `23505`
  unique violation, `23503` foreign key, `23502` not-null, `22000` data exception. The
  actual codes were discovered by running a throwaway probe script against the database
  rather than guessed.
- **Lesson**: error _messages_ belong to whichever library happens to be wrapping them and
  change between releases; SQLSTATE codes are part of the Postgres wire protocol and do
  not. A test that matches on message text passes for the wrong reason today and fails for
  the wrong reason tomorrow.

### `@next/env` broke silently under Vitest's transform

- **Issue**: `drizzle.config.ts` and the seed script loaded `.env.local` via
  `@next/env`'s `loadEnvConfig`, which worked when Node executed them directly. Reused in
  `vitest.integration.config.ts`, the whole suite failed with "DATABASE_URL must be set" —
  `@next/env` is CommonJS, and its default-export interop does not survive Vite's transform.
- **Fix**: replaced it everywhere with `lib/env/load-local-env.ts`, a four-line wrapper over
  Node's built-in `process.loadEnvFile`. The `@next/env` dependency was removed entirely.
- **Lesson**: a CJS package can work under `node` and fail under a bundler while looking
  identical in source. Where a Node built-in covers the need, it has no interop surface to
  get wrong — and one fewer dependency to keep current.

### `--font-sans` was self-referential, so the body font never applied

- **Issue**: `shadcn init` wrote `--font-sans: var(--font-sans)` into `app/globals.css`,
  assuming the layout defines `--font-sans`. `create-next-app` had named the same font
  `--font-geist-sans`. The result was a circular reference: every `font-sans` utility, and
  `--font-heading` which derives from it, resolved to nothing and the page silently fell
  back to the default sans-serif. Confirmed by grepping the built CSS, which contained the
  literal `--font-sans:var(--font-sans)`.
- **Fix**: pointed it at the name the layout actually defines,
  `--font-sans: var(--font-geist-sans)`, and left a comment naming the trap.
- **Lesson**: found while checking an IDE inspection that was itself a false positive — the
  editor flagged `--font-geist-mono` (which resolves fine at runtime) and missed the broken
  variable two lines above. Two scaffolders each generated valid code; the defect only
  existed at the seam between them. Worth verifying styling assumptions against built
  output rather than trusting that the page "looks fine", because a font fallback is
  invisible unless you know what you were supposed to be seeing.

### `pnpm dlx auth secret` runs the wrong library's CLI

- **Issue**: `.env.example` recommended `pnpm dlx auth secret` to generate `AUTH_SECRET`.
  The `auth` package on npm is **"The CLI for Better Auth"** — a different auth library
  from Auth.js/NextAuth. Running it wrote a `BETTER_AUTH_SECRET` key instead, so the
  variable the app actually reads stayed empty. There is no `@auth/cli` package.
- **Fix**: replaced the instruction with `openssl rand -base64 32` and a Node one-liner,
  and added a note naming the trap. The already-generated value was CSPRNG output, so it
  only needed renaming rather than regenerating.
- **Lesson**: short, generic npm package names get claimed by whoever registers them
  first, and `dlx`/`npx` will happily run a package you did not mean. Prefer scoped names
  or a primitive (`openssl`, `crypto.randomBytes`) for something as load-bearing as a
  signing key — and check that the tool wrote the variable you expected, not just that it
  exited 0.

### shadcn primitives were wrongly excluded from formatting and linting

- **Issue**: `.prettierignore` and `eslint.config.mjs` both excluded `components/ui/`,
  reasoning that registry code is vendored and re-syncing it would create diff churn. The
  visible result was `button.tsx` and `card.tsx` shipping without semicolons while every
  other file in the repo had them. Caught on review by reading the actual file.
- **Fix**: removed both exclusions and formatted. The components then passed the full
  type-aware ESLint ruleset with zero errors, so the exclusion had bought nothing.
- **Lesson**: shadcn/ui copies source into the repo for you to own and edit — it is not a
  dependency, and treating it like one produced inconsistent formatting a reader would
  notice immediately. The churn being avoided was hypothetical and rare; the inconsistency
  was real and permanent. When an exclusion is added "just in case", check whether the
  thing being excluded would actually have failed.

### A relevance filter in `WHERE` would have silently defeated the vector index

- **Issue**: the first draft of the retrieval query applied the relevance floor the obvious
  way — `WHERE embedding <=> $query <= 0.6`, alongside the workspace filter, with
  `ORDER BY ... LIMIT k`. It returns correct rows, and on the small data volumes a portfolio
  project sees it would have looked perfectly fine forever.
- **Fix**: split into two steps. The inner query is the shape an HNSW index can actually
  accelerate — order by the distance operator, take the top k — and the floor is applied in
  an outer select over those k rows. Same results, index still used.
- **Lesson**: an approximate nearest-neighbor index answers "the nearest k", not "everything
  within distance x". It walks its graph outward from the query point; a threshold predicate
  isn't a question that graph can answer, so the planner falls back to computing a distance
  for every candidate row. The tell is that nothing breaks — you get the right answers via a
  sequential scan, and the index you carefully created in migration 0000 sits unused until
  the table is large enough for it to matter, which is the worst possible moment to find out.

### A memoized markdown renderer silently froze citation state

- **Issue**: `Answer` passed the open citation down to the chip through
  `Streamdown`'s `components` prop — the obvious way, and it typechecks, renders, and
  half-works. Clicking a chip opened the passage, but the chip never showed itself as
  pressed. `Streamdown` wraps its output in `React.memo` with a custom comparator that
  only inspects `translations`, `prefix` and `dir`, so a changed `components` closure
  never reaches the DOM.
- **Fix**: moved citation state into a React context and made the `components` map a
  module-level constant. A context update re-renders consumers even when a memoized
  ancestor declines to re-render, and the stable object identity is what the memo wanted
  in the first place.
- **Lesson**: `React.memo` with a _custom comparator_ is not the same contract as
  `React.memo` alone — the default compares every prop, a custom one compares whatever
  its author thought mattered. Anything outside that list is invisible to it, including
  render props and component overrides. Worth reading the comparator before threading
  state through a third-party renderer, because the failure has no error: the feature is
  simply inert, and only a test that asserts the _visual_ state rather than the callback
  catches it. The test that clicked a chip and checked the panel opened passed the whole
  time.

### A modal source panel hid the thing it was there to verify

- **Issue**: the citation panel was built on a standard modal sheet — overlay, focus trap,
  page behind marked `aria-hidden`. That is the correct default for a dialog, and wrong
  for this one. Checking a citation means reading the claim and the cited passage
  _together_; a panel that dims and hides the answer removes half of what the reader came
  to compare. The tests found it indirectly: the chip's `aria-pressed` state became
  unassertable, because `getByRole` respects `aria-hidden` and the chip was now behind a
  modal — which is precisely the same reason a real user could no longer see it.
- **Fix**: `modal={false}`, no overlay, and `onInteractOutside` prevented so clicking back
  into the conversation does not dismiss the panel. Radix still moves focus into the panel
  on open and restores it on close, and Escape still dismisses; what is given up is the
  focus _trap_, which was never wanted here.
- **Lesson**: "it's a dialog, use the dialog primitive" imports a set of defaults designed
  for interruption — demand attention, block everything else, return when dismissed. A
  reference panel is the opposite: it exists to be read alongside. Worth asking what each
  default is _for_ before accepting it, and noticing when a test becomes awkward to write
  because the accessibility tree is telling you the same thing a user would.

### Transcript order was random, and only a three-message test could see it

- **Issue**: `messages` were ordered by `created_at`, with the primary key as a tiebreak.
  Both rows of a turn — the question and the answer — are written by a single `INSERT`,
  and `created_at` defaults to `now()`, which in Postgres is the **transaction** start
  timestamp, not the wall clock at row creation. So both rows carry the _identical_
  timestamp and the tiebreak decides, and the primary key is a random UUIDv4. A reloaded
  conversation could render the answer above the question.
- **Fix**: an explicit `position` column with a unique index on `(chat_id, position)`,
  assigned from the current maximum on each append. `chunks` already solved exactly this
  with `chunkIndex`; the precedent was there and the tooling did not follow it.
- **Lesson**: two things. `now()` is not a clock — it is fixed for the whole transaction,
  which is what makes it useful for consistency and useless for ordering rows written
  together. `clock_timestamp()` is the one that advances. And the test that caught it only
  did so because it wrote **three** messages across **two** calls; a two-message test would
  have passed roughly half the time, which is worse than failing. When ordering is the
  property under test, the fixture has to be big enough for a wrong order to be visibly
  wrong.

### The same stale-state bug, one level up

- **Issue**: after an upload finished processing, the chat composer stayed on "Nothing to
  search yet" until the page was reloaded by hand. `hasReadyDocuments` was computed in the
  workspace page — a Server Component — and passed down, so it was fixed at server-render
  time. `DocumentsPanel` meanwhile polled and updated its own private copy of the document
  list. Two copies of the same state, and only one of them moved.
- **Fix**: lifted `documents` into a single client component that renders both sections, so
  the flag is derived on every render from the same state the list shows. `DocumentsPanel`
  went away — with the state above it, it was only a layout wrapper.
- **Lesson**: this is the _second_ appearance of the same bug. The first was `DocumentList`
  seeding `useState(initialDocuments)`, which captured the first value and ignored every
  later one. Both look different on the surface — one a copied prop, one a value frozen at
  server render — and both are "a second copy of state that stops tracking the first". The
  Server Component boundary makes it easier to reintroduce, because a value computed there
  _looks_ like ordinary derived state while actually being a snapshot.

  The regression test was checked against the old behavior before being kept: reverted to
  the frozen prop, it fails; with the fix, it passes. A test for a bug you cannot make fail
  again is a test you have not verified.

### The demo went silent because config and data came from different machines

- **Issue**: the seeded demo document returned "I couldn't find anything relevant" for every
  question on production, while a signed-in user's own uploads answered correctly. The seed
  had embedded that document with the deterministic **fake** embedder, so its vectors and the
  live query's vectors came from two models that share no geometry. Every distance was
  meaningless noise, nothing cleared the relevance floor, and the refusal path — working
  exactly as designed — reported it as "no relevant passages".

  Nothing was misconfigured. `.env.local` sets `EMBEDDINGS_PROVIDER=fake` so development
  costs no quota; the deployed app has it unset and defaults to the real provider. Both are
  correct. Seeding production from a laptop combined **the laptop's configuration** with
  **production's database** — an environment that exists nowhere else and that no test covers.

- **Fix**: the seed now refuses to write fake embeddings to a remote database _unless the
  provider was exported deliberately_, and prints both the target host and the embedder it
  resolved before doing anything. The first version of the guard keyed on "is the host
  localhost" and was wrong — it blocked the ordinary local workflow, because the development
  database is a remote Neon branch too. The distinction that actually matters is
  **provenance, not value**: a fake you exported is a decision, a fake `loadEnvFile` supplied
  is an accident. That also rules out putting the escape hatch in `.env.local`, where it would
  authorize the very thing it caused.

- **Lesson**: an environment is three separate things — code, configuration and data — and a
  script run by hand mixes them from different sources. That hybrid is untestable by
  construction: it only exists while someone's terminal is open. The defense is not a better
  test, it is for any script touching something remote to **state what it resolved** before it
  acts. Both symptoms here were invisible in the output: the seed reported "3 passages
  embedded" and looked entirely successful, and a later run silently hit the development
  branch and reported success there too. Neither line named the database or the model.

  A related trap surfaced while fixing it: `process.loadEnvFile` deliberately does _not_
  override variables already exported, so a file quietly fills in every value you forgot —
  which is convenient until the value that matters is one you did not know was set.

### A citation the model wrote in a form the parser did not know

- **Issue**: found on the deployed app. An answer drawing on two passages rendered
  `[1, 2]` as literal text rather than two chips. The marker pattern matched a single
  number — `/\[(\d+)\](?!\()/` — and the system prompt said only that "a sentence drawn from
  more than one passage carries more than one marker", which the model reasonably satisfied by
  writing one bracket containing both.
- **Fix**: the pattern now accepts a comma-separated group and emits one link per marker, so
  `[1, 2]` becomes two adjacent chips. A group is all-or-nothing: if any member does not
  resolve, the whole thing stays literal text, because linking the valid half would silently
  drop an invented citation and make the answer look better sourced than it is. The prompt now
  also asks for `[1][2]` explicitly — but the parser is the thing that had to be lenient,
  since prompt wording is a request and output format is not guaranteed.
- **Lesson**: the tests asserted the format _we specified_, and the model produced a different
  one that satisfied the same instruction. Every test passed, on both sides of the boundary,
  because both sides were written from the same assumption. When an interface is defined by a
  prompt rather than a type, the parser has to accept the range of things a reasonable
  generator might emit, not only the one the prompt asked for — and only production traffic
  reveals what that range actually is.

### The model cited passages while saying they contained no answer

- **Issue**: found by poking the deployed app, then reproduced. Roughly one run in four, a
  refusal came back as "The provided passages do not contain information to answer your
  question `[1][2]`" — citing sources while denying they held the answer. The markers resolved,
  so real chips rendered, pointing at unrelated text. Nothing in the pipeline was broken: the
  parser, the marker mapping and retrieval all did their jobs. The prompt told the model to
  cite every factual claim and said nothing about what a marker _means_.
- **Fix**: an explicit rule — a marker asserts "this sentence came from that passage", never
  attach one to a sentence a passage does not support, and a refusal cites nothing. Measured
  against the live model before and after: 1-in-4 became 0 of 9, while a control question the
  passages genuinely answered still cited correctly 3 of 3. The control was the point; a rule
  that suppressed citations everywhere would break the product's central claim while looking
  like a fix.
- **Lesson**: two things. First, this was diagnosed wrong twice before measuring — blaming the
  prompt broadly, then blaming the demo fixture, on three anecdotes from different sessions.
  The model is non-deterministic, so _any_ theory fits three samples. Twelve calls against a
  fixed prompt settled it in about a minute, and that should have come first.

  Second, prompt rules are requests rather than guarantees, so they belong behind a structural
  defense rather than in front of one. This rule reduces how often the model misbehaves; what
  makes a regression harmless is that the client refuses to render a marker with no matching
  source. Tests can assert the rule is present and nothing more — the behavior it asks for is
  only observable against the real model, which no suite here runs.

### A citation chip that worked perfectly and could not be seen

- **Issue**: citation markers rendered as bare gray numbers with an unexplained gap between
  them, indistinguishable from the surrounding prose. The cause was a single color: the
  assistant message bubble is `bg-muted`, and the chip was also `bg-muted`. The pill was
  drawn every time, in exactly the color behind it. The "unexplained gap" was its own
  padding, invisible for the same reason.
- **Fix**: `bg-background` with a hairline `ring-border`, so the chip contrasts against the
  bubble rather than against the page. The selected state keeps its filled treatment.
- **Lesson**: every test passed, and they were reasonable tests. The component suite asserts
  the chip exposes the right accessible name, invokes the right callback, and toggles
  `aria-pressed`. All three were true of a control nobody could see. **A test that queries the
  accessibility tree proves a control exists and works; it cannot prove it is visible.**

  Worth being precise about the gap, because it is easy to assume automation covers it: axe
  would not have caught this either. Contrast checks compare text against its background, and
  `text-muted-foreground` on `bg-muted` is a designed pair that passes. What failed was
  affordance — the control did not distinguish itself from the prose — and no automated check
  tests affordance. "axe clean" is a lower bar than it sounds.

  The practical correction is to the review process rather than the code: when the question is
  how something _looks_, read a screenshot, not a transcript. Copied text preserves the words
  and discards spacing, color, and the distinction between a chip and a character — which is
  the entire content of this defect.

### A test that only passed on the machine that had the secret

- **Issue**: CI went red on four chat-route integration tests with "AUTH_SECRET is required to
  hash client addresses". Usage recording hashes the caller's address, so the chat route
  started needing `AUTH_SECRET` in every environment — but the integration config never set
  one. It passed locally because the config calls `loadLocalEnv()`, which reads `.env.local`,
  and CI has no such file. The full gate was green on my machine and red on the runner, for
  the same commit.
- **Fix**: a fixed `AUTH_SECRET` literal in `vitest.integration.config.ts`, beside the
  provider knobs that are there for exactly the same reason. Verified by reproducing the
  runner's conditions rather than trusting the change — database present, `.env.local` moved
  aside — which failed before and passes after.
- **Lesson**: this is the third variant of one bug. An environment is code, configuration and
  data, and those three arrive from different places; a file sitting on one developer's disk
  is configuration the runner does not have. The rule that keeps falling out is that **a test
  suite should carry its own configuration**, so the answer to "does this pass?" does not
  depend on whose machine is asking.

### The drift check found a drift that was already in production

- **Issue**: the first deploy after the build-time migration check shipped failed, naming
  `0003_clear_wasp` as missing from production. That was the check working — but the table it
  named had been absent for **two prior deploys**. Migration 0003 landed in one pull request
  and the `recordUsage` call sites in the next, both deploying before the check existed. So
  production had been running four inserts per request against a table that did not exist, on
  the chat, upload and retry paths, and had recorded no usage at all.

  Nothing reported it, by design. `recordUsage` catches everything and returns
  `{ recorded: false }`, because it runs on the chat path and the quality bar forbids logging
  anything that could carry message content. The catch is correct: a metering failure must not
  break someone's answer. What was missing is that the failure had no _other_ way out.
  Returning a boolean nobody reads is indistinguishable from swallowing the exception.

- **Fix**: applied the migration to production, which unblocked the deploy. The real fix is
  consuming the signal that already exists —
  [`decisions/014-usage-limiting.md`](decisions/014-usage-limiting.md) had already written down
  that `recordUsage` reports whether it recorded and that nothing reads it, filed as a
  consequence rather than a bug. It reads as a bug now. _Since done_: the usage dashboard's
  `lastRecordedAt` consumes it (`lib/usage/dashboard.ts`).

- **Lesson**: two, and the second is the one I would not have predicted.

  A silent catch has to be silent about the _error_, not about _failing_. Those are separable,
  and conflating them is what turned a missing table into an invisible one. This mattered more
  than it looks: the next slice enforces caps by querying that same table, and those query
  helpers have no catch. The identical drift would have surfaced as 500s on every chat request
  instead of as nothing — the same fault, three orders of magnitude louder, depending only on
  which function happened to touch the table first.

  And: **a guard that ships after the code it guards begins by finding a failure rather than
  preventing one.** The check was written to stop a repeat of an earlier incident, and its
  first act was to discover a live instance nobody knew about. The ordering was the mistake —
  had it landed with or before the migration it protects, production would never have drifted.
  The instinct to build the guard "before it is needed" was already too late; it was needed
  two pull requests earlier.

### A seed script that read one database and wrote to another

- **Issue**: the demo document vanished from production, and re-seeding would not restore it.
  `DATABASE_URL_UNPOOLED=<production> pnpm db:seed` reported `Seeding <the production endpoint>`, then
  `Demo workspace already present`, then `already has 1 document(s) — leaving them alone`, and
  exited 0. Production had **zero** documents.

  The script talks to Postgres through two paths. Its own client is built from
  `DATABASE_URL_UNPOOLED ?? DATABASE_URL`; the query helpers it imports from `lib/` use the
  singleton in `lib/db/index.ts`, which reads **`DATABASE_URL` and nothing else**. Exporting
  only the unpooled variable therefore pointed the workspace lookup at production and
  `listDocuments` at whatever `.env.local` held — the development branch, which did still have
  the document. The script asked one database a question about another's data.

- **Fix**: `process.env.DATABASE_URL = connectionString`, assigned before the dynamic imports so
  the singleton is constructed against the same target. The imports were already dynamic, for a
  neighboring reason, which is what made the fix a single line.

- **Lesson**: three.

  **Every line of that output was true.** The host was production, the workspace id was
  production's, the document count was a real count of real rows. Only the conclusion joining
  them was false. That is the hardest class of diagnostic to distrust, because careful reading
  confirms it — and it cost a redeploy and a connection-string change, both aimed at the wrong
  thing, before anyone doubted the script instead of the configuration.

  **A script that reuses application modules inherits their configuration, not its own.** The
  existing guard here checks that the _embedder_ was chosen deliberately, because that had gone
  wrong before. It could not see this, because the provider was correct — the divergence was in
  a variable the script never compared against itself. Any script resolving a connection
  differently from the app it imports has two databases and no way to notice.

  **What ended it was a second opinion, not more reasoning.** A throwaway script that opened
  only the URL it was handed and printed what was actually in the workspace settled in one run
  what two rounds of hypotheses had not. When two components disagree about state, the fastest
  move is a third that reads it directly.

### A 404 page that returned 200, and the boundary that caused it

- **Issue**: the workspace route answered "Workspace not available" for an id the caller may
  not see — correct words, and an HTTP **200**. It rendered the message as ordinary page
  content rather than raising a not-found, so every unreachable workspace was a _soft 404_:
  fine to a reader, invisible to logs, and an assertion crawlers and uptime monitoring would
  take at face value.
- **Fix**: `notFound()`, with the same copy moved into a segment `not-found.tsx`. That was
  half of it. Adding an app-wide `not-found.tsx` at the same time exposed that there had
  never been one — an unrecognized URL anywhere in the product fell through to Next's own
  unstyled page, which is the one screen that would look like a different product.
- **Lesson**: two, and the second was measured rather than reasoned.

  A page that _describes_ a failure is not the same as a response that _reports_ one. The
  visible layer was right, which is exactly why nobody looked: every human check passes, and
  the thing that is wrong is only observable to a machine.

  Then the fix did not work, and the reason is a Next behavior worth knowing. `notFound()`
  still returned 200 — because that segment has a `loading.tsx`, and **a Suspense boundary
  lets the framework flush the shell before the page has decided anything.** Once bytes are
  on the wire the status is committed, so a later `notFound()` can change the body and not the
  status line. Confirmed by removing `loading.tsx` and re-probing: a real 404. Restored,
  because a skeleton on a database-backed route is worth more than a status code on a page no
  crawler can reach — but the tradeoff is now a choice rather than an accident, and the test
  asserts what is actually true instead of what ought to be.

  The general shape: **streaming makes response metadata a race against rendering.** Anything
  that has to be in the headers — status, redirects, `Set-Cookie` — has to be decided before
  the first flush, and a Suspense boundary moves that moment earlier than it looks.

  Worth noting what it cost to find: the guard that produced this failure is a good one — it
  refuses to fall back to storing addresses in the clear. A version that degraded quietly
  would have shipped, and production would have recorded raw IP addresses while every test
  stayed green.

### The accessibility pass, and a test that could not have failed

- **Issue**: three things, in the order they were found.

  `@axe-core/playwright` across six surfaces reported exactly one violation, and it was real:
  `scrollable-region-focusable`, serious, on the source panel's body. A document is longer than
  the panel and that region contains no focusable children — the passage is text — so a
  keyboard-only reader could open a citation and then have nothing for arrow keys to act on.
  On the product's headline feature.

  Second, the regression test written to cover the invisible-chip bug **could not have failed**.
  It compared the chip's background against `node.closest("[data-message-bubble]") ??
node.parentElement`, and no such attribute existed — so it fell back to a transparent inline
  element and passed without ever looking at the bubble.

  Third, Streamdown renders `**bold**` as `<span class="font-semibold">`. Visually correct,
  semantically empty, and not something axe can report: from the outside a weighted span is
  indistinguishable from decorative styling.

- **Fix**: `role="region"` with an accessible name and `tabIndex={0}` on the scrollable body —
  a name rather than a bare tab stop, since focus landing somewhere unannounced trades one
  problem for another. A real `data-message-bubble` marker on the message bubble, with the
  fallback **removed** so a missing marker throws instead of silently passing. And `strong` and
  `em` overrides beside the existing `img` and `a` ones.

- **Lesson**: the automated pass is a floor, and this run measured how low.

  Reintroducing the original invisible chip — `bg-muted` on a `bg-muted` bubble — turns the
  suite red on **one** test. **All six axe scans stay green.** That is the claim demonstrated
  rather than asserted: contrast rules compare text to its own background, and
  `text-muted-foreground` on `bg-muted` is a compliant, designed pair. Nothing automated
  measures whether a control announces itself as one.

  The second finding is the more uncomfortable one, because it is the same mistake this file
  already records from Milestone 1 — a test whose expected value coincides with what a broken
  implementation produces. Knowing the failure mode did not prevent repeating it. What caught it
  was asking "what would make this fail?" and checking the selector actually matched, which is a
  cheap habit and evidently not an automatic one. **A test defending a specific regression
  should be run against that regression at least once**; it takes a minute and it is the only
  thing that distinguishes a guard from a decoration.

### Five interface faults that only using the product could find

All five came from me navigating the app after the account page and navigation landed. Every
automated gate was green: 389 unit tests, 97 integration, 49 end-to-end, axe clean on six
surfaces. None of these is the kind of thing a test suite is shaped to notice.

- **Issue 1 — no navigation link showed which page you were on.** Every destination looked
  identical whichever one you were reading.
- **Issue 2 — navigation felt broken.** Clicking a link left the previous page on screen while
  the server worked, with nothing acknowledging the click. The reflex is to click again.
- **Issue 3 — "Delete account" did not look like a button.** It read as a link and only became
  a button on hover.
- **Issue 4 — one link, two meanings.** `/w` is polymorphic: it resolves a signed-in user to
  their personal workspace and a guest to the shared demo. Labeling it "Workspace" for a guest
  described somewhere they could not go.
- **Issue 5 — the link stayed marked in the wrong place.** For a signed-in reader, `/w` matched
  every workspace including the demo, so the nav claimed "Workspace" was current while the page
  itself was headed "CiteSeek Demo" and badged read-only.

- **Fix**: `aria-current="page"` plus weight and underline; `loading.tsx` boundaries on every
  page route; `variant="destructive"` instead of `ghost`; a label chosen from the actor type;
  and an `excludes` prop so the workspace link is unmarked while reading a workspace that is not
  the reader's own.

- **Lesson**: four, and the second is the one that changed a design.

  **Three of the five are affordance faults, and this codebase now has a pattern of them.** The
  citation chip drawn in the color of the bubble behind it, the ghost delete button visible only
  on hover, and the unmarked navigation are the same defect: a control that is present, labeled,
  operable, and does not announce itself. Automated checks assert existence and behavior. Nobody
  has written the check that asserts a thing _looks like what it is_, because there isn't one.
  The pattern is strong enough now to be a review question rather than an accident: **for every
  new control, does it read as a control without hovering it?**

  **Navigating first was the better instinct, and measuring proved it.** The first fix for the slow
  navigation was a spinner beside each link, using `useLinkStatus`. I asked whether it would
  be better to navigate instantly and show a loader on the destination — which is exactly what
  `loading.tsx` does, and it is both faster to perceive and more informative, because a skeleton
  reserves the real layout and says _where_ you are going. Measuring then showed the spinner was
  worse than redundant: on a deliberately slowed server it fires for a page with no boundary, but
  **never for `/w` or `/demo`**, because those are redirect-only route handlers rather than
  client-side transitions. The one link I had actually named — "Try the demo" — was the one case
  the spinner could not help. The wrapper came out of ten files.

  **A polymorphic route needs a label chosen at the call site.** `/w` deciding where to send you
  is good design — no other route has to know a workspace id in advance — but a single fixed
  label cannot describe a destination that changes per caller. The interface has to carry the
  polymorphism the route hides.

  **The alternative fix was more UI, and the cheaper one was more precision.** Both proposals for
  issues 4 and 5 were structural: a second "Demo" tab, then a workspace switcher in a sub-header.
  Each would have added permanent chrome for a set of one real workspace plus a read-only fixture
  — the multi-workspace UI that `decisions/016-workspace-membership-deferred.md` had deferred one
  commit earlier. A dynamic label and an exclusion prop resolved both without a new surface. When
  a nav feels wrong, the first question is whether it is _lying_ rather than whether it is
  missing something.

### A test suite that exhausted its own rate limit

- **Issue**: six end-to-end specs began failing on the citation chip and on the refusal path,
  immediately after a change that touched neither. The captured page told the real story: **"The
  demo has reached today's capacity."** The development database held exactly **40** usage rows
  in the last day, which is precisely the guest daily cap. Every local guest hashes to the same
  `"local"` address sentinel, so roughly twenty runs of the suite are one caller spending one
  quota.

  `USAGE_LIMITS=off` in `playwright.config.ts` exists to prevent this — but it only applies to a
  server Playwright _starts_. `reuseExistingServer` is true locally, so a stale `pnpm start`
  left on port 3000 by anything else is attached to silently, **without the flag**, and the suite
  then fails on an unrelated-looking symptom.

- **Fix**: cleared the rows behind a host guard that refuses any database but the development
  branch, and recorded the trap in `backlog.md` with two candidate fixes — a per-run
  `x-vercel-forwarded-for` so runs stop sharing a bucket, or having the suite fail loudly when
  the server it attached to lacks the flag.

- **Lesson**: two.

  **The diagnosis was three wrong guesses deep before it was measured.** A stale server, then a
  torn build, then a missing demo document — each plausible, each wrong. What settled it was
  reading the failure's own page snapshot, which had been saying "capacity reached" from the
  first failure. Playwright writes that file on every failure and it was faster than any of the
  theories.

  **Verify the harness, not just the product.** Confirming the flag actually reached the server
  took one line — instrumenting the `webServer` command to write `process.env.USAGE_LIMITS` to a
  file — and it proved Playwright _does_ pass it, which redirected the search to
  `reuseExistingServer`. A test configuration is code; when it is the suspect, it deserves the
  same treatment as any other suspect, which here meant an experiment rather than a reading of
  the docs.

### Every button in the app lost its pointer cursor, silently

- **Issue**: reported after use — the header's sign out, both account-page buttons, both buttons
  in the delete-account dialog, send, delete document, and "Continue with GitHub" showed no
  pointer on hover. Links kept theirs, so the app was inconsistent with itself and buttons read
  as decoration.

  Not a mistake anyone made here. **Tailwind v4's Preflight sets `cursor: default` on buttons**,
  deliberately, to match the browser's own default; v3's Preflight set `cursor: pointer`. The
  upgrade removed it from every button at once, and nothing in the project had ever needed a
  cursor rule, so there was no line to notice had stopped working.

- **Fix**: one base-layer rule restoring the pointer for `button`, `[role="button"]`, `label[for]`
  and `summary`, excluding `:disabled` and `aria-disabled`. Placed in the base layer rather than
  on the `Button` component so it also covers controls this codebase does not author — Radix
  renders its own buttons for dialog and select triggers.

- **Lesson**: two.

  **This is the fourth affordance fault in the same codebase**, after the invisible citation
  chip, the ghost delete button, and the unmarked navigation. Every one of them was a control
  that existed, was labeled, was operable, and did not look like a control. No automated check
  covers this — axe considers a button with a default cursor a perfectly valid button — so the
  E2E suite now asserts computed `cursor` alongside the other things "automated checks cannot
  see", and the assertion was verified by removing the rule and watching it fail.

  **A framework upgrade can delete a behavior nobody wrote.** The dangerous changes in a major
  version are not the ones that break the build; they are the ones that silently remove a
  default, because there is no code to review, no test to fail, and no error to read. The
  pattern is the same as the false bundle claim from Milestone 3: a belief about what a
  dependency does, held without measurement, staying true right up until it wasn't.

### A link to a redirect cannot be prefetched, and cannot show a loading state

- **Issue**: reported from use — clicking "Workspace" or "Demo workspace" felt slow and gave no
  feedback, sometimes in production. Both pointed at `/w`, a **route handler that redirects**.
  That made one click two full page navigations: `/w`, which resolves the caller and answers
  307, then `/w/<id>`. Neither is a client-side transition, so the router never commits and the
  previous page stays on screen until both round trips finish.

  The `loading.tsx` boundary added earlier could not help. It renders when the router commits a
  route, and the router was never involved. Nor could a link-level pending indicator:
  `useLinkStatus` reports nothing for a navigation that is not a client-side transition — which
  had already been measured when the indicator was removed.

- **Fix**: resolve the workspace in the header and link straight to `/w/<id>`. The route handler
  stays for the case that needs it — a reader with no workspace yet, where one must be created,
  which is a write and belongs in a handler rather than a page render.

- **Lesson**: three, and the third is about the test rather than the code.

  **A redirect is invisible to the router.** Prefetching, loading boundaries and pending state
  are all built on the router knowing where a link goes. A handler that decides at request time
  defeats all three at once, and the cost is invisible locally — the round trip measured 135–174
  ms here, against 44–55 ms after. On a cold serverless function it is two cold starts back to
  back with nothing on screen, which is exactly the reported symptom.

  **The fix deleted an earlier fix.** `HeaderNavLink` had grown an `excludes` prop so that a link
  to `/w` — a prefix of _every_ workspace — would not mark itself current while the reader was in
  the shared demo. Pointing at one specific workspace makes a different one simply not match, so
  the special case and its four tests went away. Two symptoms, one cause: the link had been
  pointing at a resolver rather than a destination.

  **The verification was wrong before it was right.** The first attempt delayed every request to
  `/w/**` to simulate a cold function, and reported no loading skeleton — which looked like the
  fix had failed. It had instead delayed the _prefetch_, which is what makes the skeleton
  possible. Watching for prefetch directly showed three RSC requests for the workspace fired
  while still sitting on `/account`. **A test that suppresses the mechanism it is measuring
  reports a real number about a situation that does not exist.**

## The first answer of a session looked like the page reloading

- **Issue**: reported from local use — asking the first question in a new conversation made the
  whole page appear to re-render. Every later question in the same conversation was instant. The
  report was precise about the trigger: on send, not on typing, and only ever the first time.

- **The first diagnosis was wrong, and confidently so.** The draft question was held in
  `ChatPanel`, so every keystroke re-rendered the transcript beneath it — each `Answer`
  re-parsing its markdown through Streamdown. That is a real defect and it is fixed below, but it
  is a _per-keystroke_ cost, and the symptom being explained happened on submit. The explanation
  was reached by reading the code for something that looked expensive and stopping when one was
  found. It fit a symptom nobody had reported.

- **Measurement, against a production build and then against the dev server**: three questions
  asked in sequence on one page, timing each from click to rendered citation and recording every
  JavaScript chunk fetched in between.

  |                  | first send                      | second | third  |
  | ---------------- | ------------------------------- | ------ | ------ |
  | dev server       | **1433 ms**, chunks at +1006 ms | 54 ms  | 883 ms |
  | production build | 918 ms, chunk at +478 ms        | 54 ms  | 862 ms |

  The `Answer` component is behind `next/dynamic` — it carries Streamdown, 428 KB of parser,
  highlighter and diagram code deliberately kept out of the initial bundle. It was warmed on
  submit, on the reasoning that retrieval and the first token would cover the fetch. They did not:
  the chunk was still arriving halfway through the first answer, and in development, where Next
  compiles it on demand, it took a full second. `dynamic()` had no `loading` fallback, so
  throughout that second the assistant's bubble rendered `null` — appearing, collapsing to
  nothing, then filling in.

- **Fix**: three parts, only one of which was the reported bug.

  Warm the chunk at idle rather than on submit, so it is fetched while nobody is waiting for it —
  three chunk fetches during the first send became one. Give `dynamic()` a `loading` placeholder,
  so the space is reserved and the bubble cannot collapse. And move the draft question down into
  `Composer`, where it belongs: nothing above that component reads it.

- **Lesson**: three.

  **The third question took 862 ms with no chunks at all.** A single first-versus-second
  comparison had shown 962 ms against 46 ms, which looked decisive and was mostly noise. Three
  samples showed the timings are bimodal for reasons unrelated to chunks. The chunk fetch is real
  and worth fixing; "the first send is slow" was never the claim the data supported. **Two data
  points cannot distinguish a trend from variance, and the one-time cost had to be identified by
  what loaded, not by how long it took.**

  **Lifting state is a default, not a rule.** `ChatPanel` owning the draft followed the same
  pattern as every other panel here, and was wrong for a specific reason: no component above the
  form reads the draft, and the transcript below it is expensive to re-render. Asserted now as a
  render count rather than a duration — a timing assertion would be flaky on a loaded machine,
  and the render count is the thing that regressed. Verified by reinstating the lifted state:
  **20 transcript renders for 19 keystrokes, against 1 after.**

  **A code splitting decision is not finished when the bundle shrinks.** The split was measured
  and reported at the time as costing nothing visible. What was measured was the initial payload;
  what was never measured was the first render that needs the split-out chunk.

## Deleting a conversation asked for no confirmation

- **Issue**: reported from local use. The delete control sits beside rename in a dense list, both
  icon-only and adjacent, and deletion is permanent and immediate.

- **Fix**: an `AlertDialog`, naming the conversation and its message count.

- **Lesson**: the confirmation is deliberately lighter than the account one, which requires
  typing a word. What is lost here is one conversation, not an account, and a typed confirmation
  on every row of a list trains the reader to type through it. **The dialog's job is not to add
  friction but to say which conversation is about to go** — that is the part a misclick got
  wrong. The documents list has the same shape of control and no confirmation; that inconsistency
  is filed in the backlog rather than fixed in passing.

## The conversation list did not know a turn had happened

- **Issue**: reported from local use — the message count beside a conversation stayed at its old
  value until the page was reloaded. The same gap hid a second symptom nobody had reported yet:
  the title generated from a first question did not appear either, because it is written by the
  same request.

- **Cause**: the list is server-rendered from the database, which is the right call — one source
  of truth, no client-side copy to drift. What was missing is the other half of that arrangement.
  `router.refresh()` was already wired to rename and delete, both of which are initiated _by_ the
  list. A turn is initiated by the composer, and nothing connected the two.

- **Fix**: `useChat`'s `onFinish` calls back to `WorkspaceSections`, which already owns
  `refreshFromServer`. Passed only for a signed-in reader: a guest's turns are never persisted, so
  a refetch would re-render identical markup.

- **Lesson**: two.

  **The race was checked before the fix relied on it.** The route persists inside `streamText`'s
  own `onFinish`, so "the stream has closed" and "the rows are committed" are not obviously the
  same moment. If the body could close first, refreshing on completion would read a count one
  turn behind — the same stale number, arriving a second later instead of on reload, which is
  harder to notice and harder to explain. An integration test now consumes the stream and queries
  immediately, with nothing awaited in between. It passes, and it will fail loudly if the route's
  persistence ever moves into `after()`.

  **A cache is only as good as its invalidation, and this one had two of three.** Rename and
  delete refreshed because the code doing the mutating was the code displaying the data. The
  turn did not, because the mutation happened somewhere else in the tree. **When a
  server-rendered view is the single source of truth, every writer needs to know it exists — not
  just the writers that live next to it.**

## Three from one session of using the app on a phone

- **Issue 1 — the wordmark shrank to fit.** The header's links, the session email and the
  sign-out control shared one row. Below `sm` the row ran out of space and the browser resolved
  it the only way it could: the wordmark is an `<Image>`, so it scaled down rather than wrapping.
  A logo whose size depends on the length of your email address looks broken.

- **Fix**: a sheet below `sm`, holding the same destinations plus the session's exit. The exit
  had to move with them rather than be hidden — a session with no visible way out is a trap on a
  shared machine, and that is most true on the devices the sheet exists for.

- **Issue 2 — Usage was not in the navigation**, which was a deliberate call and the wrong one.
  The original reasoning holds up on its face: usage is per-workspace, and a link in a global
  header needs a destination on every route. What it missed is that the header **already
  resolves the workspace**, for an unrelated fix to a redirect. The id was in hand the whole
  time. A page reachable only from the body of the page it measures is a page nobody opens.

- **Fix**: in the header, omitted entirely when there is no workspace yet. Removed from the
  workspace body in the same change — two links to one destination is not redundancy, it is a
  second thing to keep in sync, and the E2E would have hit two matches for the same name.

- **This introduced a defect worth recording, because it was caught by writing the test rather
  than by using the app.** Each nav link decided for itself whether it was current by
  prefix-matching the pathname. That worked while no destination lived inside another.
  `/w/<id>/usage` starts with `/w/<id>`, so on the usage page **both links marked themselves as
  the current page** — invisible on screen beyond two bold items, and a screen reader announcing
  "current page" twice. Only the container knows every href, so the rule moved there: longest
  match wins. Prefix matching is still right _within_ a destination, which is what keeps
  Workspace marked while reading a conversation inside it.

- **Issue 3 — deleting the last conversation left its messages on screen.**

- **Cause**: `useChat` seeds from `initialMessages` **once per mount** and then owns its state.
  That is correct — otherwise a streaming answer would be wiped by every re-render — but it means
  a new `initialMessages` prop is ignored. Deleting the last conversation refreshed the server
  data, handed the panel an empty list, and changed nothing.

- **Fix**: `key={activeChatId ?? "none"}`, so the conversation is the component's identity and a
  different conversation is a different component.

- **Lesson**: two.

  **The reported bug was the harmless half.** Deleting the last conversation leaves a stale
  transcript with nothing behind it — visibly wrong, and nobody is misled. The same cause meant
  **switching between conversations would show the previous one's messages**, which is a
  transcript attributed to the wrong conversation. Nobody had reported it. Fixing the reported
  symptom without asking what else shared the cause would have left it.

  **The mock had to be made faithful before the test could fail.** The existing `useChat` stub
  returned a fixed empty array, so neither case could be expressed. Returning `options.messages`
  directly would have been worse: the mock would follow the prop on every render, and the test
  would pass with or without the fix. It now holds the seed in `useState`, mirroring what the
  real hook does — and both tests fail without the key, which is the only reason to trust them.

## The seed was idempotent toward the wrong thing

- **Issue**: found while converting the demo document to a PDF, before it could bite.
  `seedFixtureDocument` returned early whenever the demo workspace held **any** document. That is
  idempotent in the sense CI checks — run it twice, nothing changes — and it also guaranteed that
  no already-seeded database would ever pick up a change to the fixture. Switching the handbook
  to a PDF would have been a no-op on every environment that mattered, production included, and
  the seed would have printed a success line while doing nothing.

- **Fix**: key the decision on the filename. The fixture is present and the run is a no-op; a
  superseded version is present and gets replaced; neither is present and it gets created.
  Anything else in the workspace is left alone, because this owns one document rather than the
  workspace. The decision moved into a pure function so it could be tested without a database —
  six cases, including "both filenames present", which is what a half-finished run leaves behind.

- **Lesson**: **idempotence is not convergence.** "Running twice changes nothing" is satisfied
  perfectly by a script that does nothing at all. What a seed actually has to promise is that the
  database ends in the intended state, whatever state it started in. The check that made it
  idempotent was the check that stopped it converging, and the two read identically at the call
  site.

## A PDF parser emptied the array it was given

- **Issue**: a new integration test ingested the committed demo PDF twice — once to assert page
  numbers, once to assert the text. The second failed with **"This PDF could not be read. It may
  be corrupt or password-protected"**, about a file the first call had just read successfully.

- **Cause**: PDF.js takes ownership of the typed array it is handed and detaches it. Measured on
  the fixture: **68,066 bytes before the call, 0 after.** The second call is not reading a
  different file, it is reading nothing.

- **Fix**: read a fresh copy per ingestion in the test.

- **Lesson**: **the codebase already said so.** `extract.ts` carries a comment written a
  milestone earlier stating exactly this, ending "documented because the failure it would cause is
  silent". The test was written against the function's name rather than its documentation. The
  comment was also slightly optimistic — it predicted a later read would see an empty buffer,
  where PDF.js in fact throws a message that blames the file — so it now records the measured
  numbers and the wording of the error, which is what someone hitting this will search for.

## A performance regression that did not exist

- **Issue**: dark mode landed, Lighthouse was re-run on the landing page, and the score dropped
  from **99 to 93** with total blocking time up from **50 ms to 300 ms**. Read at face value that
  is a serious regression from a feature that was supposed to be free.

- **It was noise.** Three runs of each build, same machine, same server:

  |        | Performance | Total blocking time | Script evaluation |
  | ------ | ----------- | ------------------- | ----------------- |
  | before | 95, 95, 95  | 30, 30, 20 ms       | 189, 186, 179 ms  |
  | after  | 97, 95, 95  | 40, 20, 20 ms       | 173, 176, 180 ms  |

  Identical. The original 99 and the original 93 were both outliers of the same distribution.

- **Lesson**: **total blocking time is the noisiest number Lighthouse reports**, and it is the one
  most likely to move when you have just changed something and are looking for a reason. One run
  against one run cannot separate a change from variance — the same mistake as reading a single
  first-send timing as proof that a chunk fetch was the bottleneck. The structural claim was worth
  more than the score anyway, and it is checkable directly: the built HTML has **zero inline
  scripts in `<head>`** and no `suppressHydrationWarning`, which is the whole point of putting the
  preference in a cookie.

## A click lost between two working mechanisms

- **Issue**: the theme end-to-end tests failed intermittently — roughly one run in three, only
  under the full suite, never when the file ran alone. The assertion timed out waiting for the
  class to change.

- **The first two explanations were both wrong.** Raising the timeout to 15 s did not help.
  Suspecting `revalidatePath("/", "layout")` of slowing the suite, removing it did not help
  either — though it did confirm that failing runs took 37–40 s against 21–24 s for clean ones.

- **Cause**: the control is a server action inside a plain form, which works twice over — the
  browser posts it natively before hydration, React intercepts it after. A click landing _during_
  hydration falls between the two and is **dropped rather than delayed**. That is exactly why a
  longer timeout could never help, and why it only appeared under load, where hydration takes
  longer.

- **Fix**: the test waits for hydration before clicking. Four consecutive clean runs after, and
  the suite got faster.

- **Lesson**: **"raise the timeout" is a hypothesis, and it should be treated as one.** A timeout
  that does not fix a flake has told you something specific — the work is not slow, it never
  started — and that is more informative than a passing run would have been. A real reader can hit
  the same window; it is narrow and the control is not on the critical path, but the test now
  documents it rather than hiding it behind a longer wait.

## A dark-mode variant that covered one of the two dark modes

- **Issue**: found while wiring the new logo, not by a failing test. The palette switches on
  either an explicit `.dark` class or `prefers-color-scheme`, but the Tailwind variant was written
  as `@custom-variant dark (&:is(.dark *))` — **class only**.

- **Why that matters more than it looks**: the palette itself is CSS variables, so a system-dark
  reader did get dark colors. What they did not get was any `dark:` utility, and shadcn's
  components are full of them — `dark:border-input`, `dark:bg-input/30`, `dark:hover:bg-muted/50`,
  `dark:aria-invalid:ring-destructive/40`. Light-mode component styling over a dark background, on
  the path most readers arrive by, and invisible to every test in the suite because they all set
  the cookie.

- **Fix**: the block form of `@custom-variant`, emitting both the class selector and the media
  query, with `@slot` for the utility's declarations. Guarded by a test that reads `globals.css`
  and asserts both branches are present, and by an end-to-end test comparing the two paths.

- **Lesson**: two.

  **A feature with two entry points needs both tested, and the cheap one is the one you skip.**
  The cookie path was tested from the first commit because it is the one with a button. The system
  path had no UI, so nothing exercised it — and it is the default for everyone who never touches
  the toggle.

  **The first version of that comparison test reported a difference that did not exist.** It
  compared "the first link matching /demo/i" across the two paths — but the header renders
  differently for a visitor with a session than for one without, so it measured a nav link against
  a landing-page button and reported `0.1` against `0.15`. The fix was to probe an element
  guaranteed identical on both paths. **A comparison test is only as good as its claim that the
  two things being compared are the same thing**, and that claim deserves the same scrutiny as the
  assertion.

## The metric that could not see half of what it measured

- **Issue**: found by reading, not by the tool. After a pass that reported comment density down to
  21.5%, `components/site-header.tsx` still carried an 18-line block justifying two class names and
  a 19-line block explaining one ternary. The number said the work was done; the file said it was
  not.

- **Cause**: the script counted a line as a comment when it started with `/*`, `*` or `//`. A JSX
  comment starts with `{/*`, and the prose inside it is indented plain text with no leading `*`.
  So **every JSX comment in the codebase was counted as code** — both missing from the numerator
  and inflating the denominator. In components, which is where the longest blocks were, the
  measurement was blind to precisely the comments being audited.

- **Fix**: track block state properly — open on `{/*` or `/*`, close on `*/`, count everything
  between. The corrected figure for the same tree was **23.4%**, not 21.5%. Every intermediate
  number reported during that pass was understated.

- **Lesson**: two.

  **A measurement that only ever moves in the direction you want is not yet evidence.** The number
  fell steadily through the pass and each drop read as progress, which is exactly when nobody
  re-derives it. It took a human opening a file and seeing an essay to expose it.

  **When a tool and a reading of the source disagree, the source wins and the tool is the defect.**
  The instinct is to explain the discrepancy — this file is small, percentages are noisy. The
  useful move is to assume the instrument is wrong and go check it.

## Screenshots the test fakes were not allowed to take

- **Issue**: the README needed four screenshots, and the obvious way to produce them was the
  setup the E2E suite already uses — a local production build with `CHAT_PROVIDER=fake` and
  `EMBEDDINGS_PROVIDER=fake`. Deterministic, offline, no quota spent. It would have produced
  images that lie.

- **Why**: the fake embedder is a hashing bag-of-words vectorizer. That is the right shape for
  its actual job — it proves the pipeline stores, retrieves and orders — but it is not semantic,
  and nothing in the suite depends on it being semantic. Asking the seeded handbook _"do I have
  to keep receipts for expenses?"_ under the fake retrieves the **laptop-encryption** passage.
  The answer streams, the chip renders, the panel opens on a highlighted passage, and every
  assertion in the E2E suite passes — because each one checks that a citation _resolves_, not
  that it is _right_.

  A screenshot has no assertions at all. It shows a reader the chip and the passage side by
  side, which is precisely the thing the fake gets wrong, on the one claim the whole project is
  built on.

- **Fix**: shoot the deployed app. Real embeddings, real model, a guest session on the public
  demo. The cost is output that is not byte-reproducible and a little quota per run, both
  recorded in the script's header so the next person does not "fix" it back.

- **Lesson**: **a fake is scoped to the assertions written against it, and an image asserts
  nothing.** Every existing use of this embedder is sound; the same fake became dishonest the
  moment the output was a picture instead of a boolean. Before reusing a test double in a new
  context, ask what it is allowed to be wrong about — and whether the new consumer is checking
  that.

## A link that started a session for everyone who looked at it

- **Issue**: reported from the outside as a rendering glitch — click the wordmark on the landing
  page and the calls to action change from "Get started" to "Continue in the demo", but the
  header keeps showing no navigation until you visit another page or reload.

- **Cause, which is not a rendering bug at all.** `/demo` is a `GET` route handler that sets a
  guest cookie, and Next prefetches `<Link>` targets as they enter the viewport. So loading the
  landing page _ran the handler_, and every visitor was handed a guest session without touching
  anything. Measured rather than reasoned: `/privacy` (no demo link) minted no cookie, `/` minted
  `citeseek.guest`, and `/` with JavaScript disabled minted none.

  The two-part symptom then follows exactly. The cookie arrives with the same response that
  rendered the page, so that render is still anonymous. The next request has the cookie, and the
  route segment re-renders as a guest — while the **header lives in a layout**, which a
  same-layout navigation reuses rather than re-renders. Page updated, header did not.

- **Worse next door**: `/w` is the same shape and calls `getOrCreatePersonalWorkspace`. A
  prefetched link to it creates a workspace.

- **Fix**: `prefetchFor()` in `lib/links.ts`, one list of the GET routes that write, applied at
  every link to them. A list rather than seven scattered `prefetch={false}` props, because the
  failure is silent and the next link is easy to add without one. An E2E test asserts that
  loading the landing page leaves no session cookie.

- **Then it took a test down with it, which is the more interesting half.** Disabling those
  prefetches broke `a choice applies immediately and survives navigation`. The theme control is a
  form posting to a server action, and a click landing before hydration is **dropped, not
  delayed**. The suite's guard against that was `waitForLoadState("networkidle")` — and it had
  only ever worked because the prefetch traffic happened to keep the network busy until
  hydration finished. Removing the prefetches removed a guard nobody knew was load-bearing. It
  now waits for React's own `__reactFiber$` key on the button, which is the actual signal; the
  suite is also ~10s faster for not waiting on idle network.

- **Lesson**: three.

  **A `GET` that writes will eventually be called by something that never clicked.** Prefetchers,
  crawlers, tab restore, link previews. This is the third instance in this project — `/c/new` was
  a link until the same defect made it a form POST — which is why the rule is now a list in code
  rather than a habit.

  **A user-visible symptom can be two bugs deep.** "The header does not update" is true, and
  fixing the header would have left every visitor still collecting a session cookie from a page
  they only read.

  **A test can pass for a reason unrelated to what it asserts.** `networkidle` never checked
  hydration; it correlated with it. Correlation held until an unrelated change removed the
  traffic, and then a real assertion started failing for a reason that had nothing to do with the
  thing it tests.

## A space that existed in the source and not on the page

- **Issue**: reported by reading the deployed privacy policy, which said CiteSeek stores the text
  "extractedfrom documents you upload". The source had a perfectly ordinary space:
  `<strong>text extracted</strong> from documents you`.

- **Not a typo, and not stale output.** Checked the bytes — a plain `0x20`, no non-breaking
  space, no zero-width character. Checked the build was current by confirming an unrelated change
  from the same branch appeared in the served HTML. The React payload itself showed the space
  already gone: `"stores the "`, the `strong` element, then `"from documents..."`.

  The same construct on `/about` — `<em>is</em> right,` — renders its space correctly. The
  tooling could not explain the difference from inspection, and stopped rather than invent a reason.

- **Fix**: restructure so no whitespace sits at the tag boundary — the emphasis now ends the
  clause and is followed by a comma. The first attempt, an explicit `{" "}`, **was silently
  reverted by Prettier**, which collapses it back into the plain space that gets dropped. So the
  obvious fix is not just fragile, it does not survive `pnpm format`.

- **Lesson**: two.

  **Whitespace in JSX is not a character you typed, it is an output of a transform.** Anywhere a
  space sits between an inline tag and a word, it is a value being computed rather than stored,
  and it can be computed to nothing. Phrasing that keeps punctuation at the boundary has no such
  dependency.

  **A formatter can revert a fix.** The `{" "}` looked right, passed review by eye, and was gone
  by the time the file was saved. Any fix that consists of formatting-significant whitespace has
  to be re-read _after_ the formatter has run, not before.

## The third database mix-up, and why the guard from the second one missed it

- **Issue**: `pnpm db:seed`, aimed at production, ran against the development branch and reported
  complete success. The deployed demo went on serving the old fixture through a redeploy while
  every line of the seed's output said it had worked.

- **Cause, in two halves.** `.env.local` supplies `DATABASE_URL` to any shell that did not
  **export** one, so a terminal where the production URL was set rather than exported quietly got
  the development one.

  The half that made it invisible: **Neon branches are copy-on-write clones.** The dev branch was
  created from production, so it carries the same workspace id, the same document ids, the same
  row counts. Every identifier the script printed was correct against either database. There was
  no wrong-looking value in the output to notice.

  **The hostname is the only field that distinguishes them** — and it is the one nobody reads.
  The script did print it.

- **Why the existing guard did not help.** `assertEmbedderWasChosen` refuses to seed a remote
  database with the fake embedder. That is the _previous_ incident in this family, and the guard
  is shaped exactly like it: it checks which embedder, never which database. The next bug in the
  same family walked straight past it.

- **Fix**: none yet in code — recorded in `docs/backlog.md` as a host guard in the same shape as
  the embedder one. The seed already resolves and prints the host, so refusing an unconfirmed one
  is cheap.

- **Lesson**: three occurrences make this the project's most repeated defect, and each had a
  different mechanism — an env var read by two clients, a pooled/unpooled split, and now an
  unexported variable against an identical clone.

  **A guard is shaped like the bug that produced it.** Writing one closes that instance, and it
  is tempting to treat the class as handled. The useful question after fixing any near-miss is
  what _else_ could produce the same outcome, because the next occurrence will arrive by a route
  the guard does not inspect.

  **Printing a value is not checking it.** The distinguishing field was on screen every single
  run. Output a human is expected to compare is not a control; a control refuses.

## A guarantee that passed its test and failed in production

- **Issue**: the relevance floor — the mechanism behind this project's headline claim — was
  admitting every ungrounded question on the deployed app. Measured with the new harness
  (`pnpm eval:retrieval`, ADR 020): at the shipped `MAX_DISTANCE = 0.6`, **10 of 10**
  unanswerable questions cleared it. Against the demo's own handbook, _"Who won the world cup in
  1998?"_ scores 0.532 — so production would have answered it, citing a remote-work policy.

- **Why every test said otherwise.** `e2e/chat.spec.ts` asserts exactly this: ask something the
  documents cannot answer, get a refusal citing nothing. It passes, and always did. It runs the
  **fake embedder**, whose distances live in an unrelated numeric range and are compared against
  a different threshold (`0.88`). The test proves the refusal _path_ works — the branch, the
  copy, the absent chips — and says nothing about whether the branch is ever taken.

  The threshold for the real model was never tested by anything, and the code said so:
  _"Provisional — needs tuning against real documents, which is the one thing no test here can
  do for us."_ That sentence was accurate and was read as a to-do rather than as an open hole.

- **Fix**: `0.6` → `0.40`, measured rather than guessed. The deeper finding is that no threshold
  is correct: the closest-chunk distances for answerable questions (0.284–0.411) **overlap**
  those for unanswerable ones (0.332–0.494), so every value trades false refusals against false
  accepts. `0.40` is the least bad point on this corpus, and the demo separates cleanly at it.

- **Lesson**: two.

  **A fake can prove a mechanism and hide the parameter that makes it work.** The refusal branch
  and the threshold that selects it are different things, and the suite covered one while the
  README described the other. Whenever a test double replaces the thing a number was calibrated
  against, that number has no coverage — however green the suite is.

  **"Provisional" in a comment is not a test.** The uncertainty was documented honestly at the
  point of decision and then behaved exactly like a resolved question for four milestones,
  because nothing failed. A known unknown needs something that fails, or it is just a note.

## The documented way to migrate production migrated development instead

- **Issue**: the README's production runbook read
  `DATABASE_URL='<production-url>' pnpm db:migrate`. Every `db:*` entry point —
  `drizzle.config.ts`, `check-migrations.mts`, `seed.mts` — resolves its connection as
  `DATABASE_URL_UNPOOLED ?? DATABASE_URL`, and `.env.local` sets **both**, pointing at
  development. Overriding only the second one leaves the first in place, so the documented
  command connects to development, applies nothing, and exits 0.

- **Why nothing caught it.** There is nothing to catch. The fallback resolves to a valid
  connection string; a valid string is not an error. `db:migrate` has no equivalent of the
  seed's host confirmation, because that guard was written for the seed's incident and is
  shaped like it. And the failure is silent in the specific way this project keeps
  rediscovering: Neon branches are copy-on-write clones, so the wrong database returns
  right-looking output.

- **Found by asking, not by testing.** The question was "the README says `DATABASE_URL`, is
  that wrong?" — nobody had run the command against production yet, so the defect had no
  symptom to notice. The runbook had been wrong since the section was written.

- **Fix**: both recipes now set `DATABASE_URL_UNPOOLED`, with `pnpm db:check` first as the
  read-only pre-flight that prints the host it is about to change. The README also now says
  _why_ schema changes take the unpooled endpoint — the pooled one is PgBouncer in transaction
  mode, and DDL wants a session that outlives a statement.

- **Lesson**: **a `??` fallback is a chain, and overriding it means overriding the link that is
  read, not the one you remember the name of.** The fallback exists so a machine without the
  preferred variable still works — and that same property lets a machine _with_ it ignore what
  you typed on the command line.

  The wider one: **documentation is not covered by anything.** Tests, types and lint all read
  the code; a runbook is prose that produces side effects on production infrastructure, and the
  only thing checking it is whoever runs it. That makes a runbook the one place where being
  approximately right is indistinguishable from being wrong, and it should be treated as code
  under review rather than as commentary around it.

## Turning a paragraph into a button silently switched off its truncation

- **Issue**: making the document filename openable replaced
  `<p className="truncate">` with `<button className="truncate">`, keeping the class. On a
  phone the filename ran out from under the status badge and past the card's edge. Reported
  from a real device at 375px, where the name simply left the box.

- **Cause**: `truncate` is `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`,
  and all three need an element whose width is constrained by something other than its text.
  A `<p>` is block-level, so it fills the `min-w-0 flex-1` parent and truncates. A `<button>`
  is `inline-block`, so it sizes to `max-content` and the parent's constraint never reaches it.
  The class was still there, still valid, and did nothing. Fixed with `block w-full`.

- **Why nothing caught it.** Every layer was blind to it for a different reason, which is the
  part worth keeping. jsdom has no layout engine, so a unit test asserting the class is present
  passes on markup that overflows. axe has no opinion on text escaping its container. And the
  E2E suite runs at a desktop viewport, which is wide enough that a 38-character filename fits —
  the defect existed at every width below about 500px and at none above it.

- **Fix**: the CSS change, plus a Playwright test at 375px that compares bounding boxes — the
  filename's right edge against the badge's left edge and the row's right edge. An assertion
  about geometry rather than about classes, because the class was never the thing that was
  wrong.

- **Lesson**: **changing an element's tag changes its formatting context, and the classes on it
  do not announce that they stopped working.** Swapping `p` for `button`, `div` for `span`, or
  `a` for `button` is not a semantic-only edit; display, default margins, and how the parent's
  width reaches the child all move with it.

  The wider one: **a viewport is a test input.** This suite parameterizes over light and dark
  themes because a palette bug was invisible in one of them, and the same reasoning applies to
  width — it just had not been applied. One narrow-viewport case now exists; the honest reading
  is that it should have existed before there was a bug to justify it.

## A user-research finding that was half observation and half invention

- **Issue**: the write-up of the first cold-reader session recorded that the reader "ignored the
  suggested questions on screen," and drew a conclusion from it — that a canned question reads
  as a demo while the document reads as the real thing. **There are no suggested questions on
  that screen.** The empty chat state renders two sentences and a composer. There are no
  example questions anywhere in the app — the refusal (ADR 017) lists document _filenames_ and
  advises reusing the document's own wording, which is a different thing.

- **How it happened.** The observed part was real: she clicked the document, repeatedly, and
  nothing happened. The explanation was reconstructed afterward from what the app _ought_ to
  have offered a first-time reader, and written in the same voice as the observation. Nothing in
  the sentence marked which half came from watching and which from assuming.

- **Why nothing caught it.** Nothing checks prose. It went into `docs/backlog.md`, was reviewed
  as part of a diff whose subject was a UI change, and merged. It was caught later by someone
  asking "are you sure? where are they?" — which is the only mechanism that was ever going to
  catch it.

- **Fix**: the paragraph now records what the screen actually offered, which makes the finding
  stronger rather than weaker — she had nothing to work from at all, so clicking the document
  was the only move available. Two items were added to the open list that the invented
  explanation had implicitly closed: showing examples in the empty state, and the fact that
  the empty state says "your documents" on a shared demo where they are not yours.

- **Lesson**: **an invented explanation is worse than no explanation, because it closes the
  question.** Written as fact, it retired "should the empty state suggest questions?" — a live
  design decision — by implying it had been tried and had failed. A gap left open gets filled;
  a gap filled with a plausible story does not.

  The practical rule: when writing up what a user did, the observation and the interpretation
  need to be visibly different sentences. "She clicked the document three times" is evidence.
  "Because the suggestions read as canned" is a hypothesis, and it has to be labeled as one or
  verified against the screen she was actually looking at.

- **Postscript: the correction contained the same defect.** The first fix asserted that the
  refusal "already builds" example questions — it does not; it lists filenames. Written while
  fixing a fabricated claim about the same screen, without opening the component either time.
  The reflex on being caught is to write the correction immediately, and speed is exactly what
  produced the original error. **A correction is a claim and earns no discount**; it wants the
  same check as the thing it replaces, and being sure enough to feel embarrassed is not
  evidence. Both errors would have been caught by opening one file for ten seconds — which is
  also what changed the backlog item, since "move the copy that already exists" and "author
  content that does not" are different pieces of work.

## An audit that read the code and not the reasoning

- **Issue**: an automated repository audit produced a well-structured report whose
  **highest-priority recommendation was to add an MIT or Apache license**. This repository has no
  license file on purpose — that is all rights reserved, and it is a standing commercial decision
  written down before any code existed. MIT would let anyone take a project its author is weighing
  commercializing and sell it. The README has carried a `## License` section saying so since the
  week before the audit ran.

- **Why it was persuasive.** Everything around the recommendation was correct. It read the ESLint
  config and noticed `any` is banned. It read the CI workflow and described the integration job's
  Postgres service and double seed accurately. It quoted real latency numbers from the README. A
  reader with no context would have had no reason to doubt the one item that mattered.

- **It had been told, in a file it quoted.** `docs/strategy-plan.md` — tracked, public, in the
  repository — says: _"This repository is public but carries no license file, which means all
  rights are reserved. Read it, learn from it, link to it; it is not licensed for reuse."_ The
  audit **cited that same file five times** for the roadmap and milestones, then recommended MIT.

  So this is not a report that lacked context. It read the document containing the answer and
  produced the opposite of it, because "add a LICENSE" is what a repository audit says. The
  finding came from the template, not from the repository, and the accurate citations around it
  were what made it look earned.

- **Four checkable claims were also wrong**, and checking them took one command each: that no
  coverage metric is enforced (`vitest.config.ts` enforces 90% on `lib/rag` and `lib/ai`), that
  the deployment uses Edge Functions (they are Node; `vercel.json` pins a region, not a runtime),
  that UI text "likely goes through i18n" (there is none), and that the E2E suite needs an email
  auth setup (there is no email auth). The tell was in the prose: _"not shown in code, but per
  docs"_, _"the `vercel.json` likely pins…"_, _"Vitest likely collects it"_. Hedged verbs marking
  the places it did not look.

- **Fix**: one recommendation was kept — Dependabot, genuinely absent and genuinely useful. Two
  were rejected as actively harmful: the license, and `CONTRIBUTING.md` with issue templates,
  which invites contributions to unlicensed code and creates exactly the ownership ambiguity the
  licensing decision exists to avoid. The rest were already done or stale.

- **Lesson**: **citing a document is not reading it.** The failure was not missing context — the
  context was quoted five times. It was a stock recommendation, emitted because most repositories
  need one, wrapped in enough real detail to look derived from this one. The correct findings
  around it lent it their credibility.

  Two things follow. The recommendation to check hardest is the one marked **highest priority**,
  because it is the one someone acts on without reading further. And the filter that catches this
  class: for each recommendation ask _what would have to be true of this project for this to be
  right?_, then go and check. "Add a license" is right for a library seeking adoption and wrong
  for a product keeping its options open — nothing in the code distinguishes them, one sentence
  in `docs/strategy-plan.md` does, and it was there the whole time.

## A deletion promise the schema could not keep

- **Issue**: the privacy page states that deleting an account removes "the account, its workspaces,
  every document in them, every conversation, and **every usage record**." It did not remove usage
  records. `lib/users/deletion.ts` deleted one row and relied on `ON DELETE CASCADE` for the
  rest — and no cascade reaches `usage_events`, because `actor_id` is `text`, not a foreign key. It
  has to be: the same column holds guest ids, which point at no user at all.

- **Found in production data, not by reading.** A usage report run for an unrelated question showed
  two signed-in accounts, one of them an opaque UUID with no matching row: 8 requests and 11,085
  tokens still attributed to an account that had been deleted weeks earlier. The dates lined up with
  my own test of the deletion flow.

- **Why the code looked right.** The function carries a diagram of the cascade tree, and the tree is
  accurate — every table in it does cascade. `usage_events` simply is not in it, and nothing
  in the file suggested a table was missing. A comment that documents what a mechanism covers reads, at a
  glance, as documenting that the mechanism covers everything.

- **Fix**: an explicit scoped delete inside a transaction, plus two integration tests — one
  that the records go, one that another account's records stay, because a truncate would also
  have passed the first.

- **Lesson**: **a structural guarantee only covers what is structurally attached.** The schema was
  deliberately shaped so erasure could be one statement, and that shape is good — but it made the
  one table outside the graph invisible, because the reasoning "the cascade handles it" is not
  checkable by looking at the deleting code.

  Two things would have caught it earlier and neither existed: a test asserting the _absence_ of
  rows in every table that references an actor, and a report showing what production actually holds.
  The second is what found it, which is an argument for having such a report at all.

## Six advisories Dependabot could not fix, and the setting that moved

- **Issue**: Dependabot retried security updates for six advisories — four `postcss`, one `esbuild`,
  one `sharp` — and failed every time. The reason was not the advisories. Three copies of `postcss`
  (8.4.31, 8.5.23, 8.5.25) and three of `esbuild` (0.18.20, 0.25.12, 0.28.1) were installed at once.
  The patched versions were **already in the tree**; old ones sat beside them, pinned by a parent's
  range rather than by `package.json`. Dependabot edits manifests, so there was nothing to edit.

- **Fix**: `overrides`, which forces one version across the whole graph. Both targets were versions
  already installed, so it deduplicates rather than introducing anything — `postcss` to 8.5.25 and
  `esbuild` to 0.28.1, and both collapsed to a single copy.

- **The setting has moved, and pnpm said so rather than ignoring it.** `pnpm.overrides` in
  `package.json` is where every guide still puts it; under pnpm 11 the field is **not read**. The
  install printed `The "pnpm" field in package.json is no longer read by pnpm` and carried on with
  `Already up to date` — which, without the warning, would have looked exactly like a fix that
  worked. It belongs in `pnpm-workspace.yaml` now.

- **`sharp` was left alone deliberately.** Which version fixes those libvips CVEs is not something
  to guess at for a native image library, and the path is unreachable here — nothing uses
  `next/image`, so libvips is never entered. Waiting for Next to bump it is the honest answer.

- **Lesson**: **an advisory names a package, not a copy of it.** A lockfile can hold several
  versions of one dependency, and "we upgraded it" can be true of the copy you edited and false of
  the one that got installed. Whatever tool reports the alert is reading the lockfile, so the
  question worth asking first is not "is it patched?" but "how many of it are there?"

## A hardening change that took production sign-in down

- **Issue**: `auth.ts` carried `trustHost: true` with a comment explaining that Vercel preview
  deployments serve from a different host each time. An outside review flagged the unconditional
  value as something an interviewer would poke at, and suggested gating it on `VERCEL_ENV` or
  setting `AUTH_URL` in production. Both were done. Production sign-in returned
  `?error=Configuration` — "Sign-in is not configured correctly" — for every visitor.

- **Cause**: `trustHost` is not about having a canonical URL. It controls whether Auth.js will
  read the forwarded host headers. Every request to this app arrives through Vercel's proxy, which
  terminates TLS and sets those headers itself, so with `trustHost: false` Auth.js cannot resolve
  the callback for the request in front of it — in production exactly as much as on a preview.
  `AUTH_URL` pins the URL Auth.js _advertises_, not the host it is _allowed to read_, so setting
  it changed nothing. Nor did setting it to the `/api/auth` form.

- **Why nothing caught it.** Three layers, three reasons, and the third is the one worth keeping.
  The unit and integration suites never construct a request through a proxy. The E2E suite runs
  against `localhost`, where the header does not exist. And **the change was gated on
  `VERCEL_ENV === "production"`, which is the one branch a preview deployment never takes** — so
  the preview built for the pull request exercised the _old_ path and went green. Production was
  the first place that code ever ran.

- **What the trace showed**, once there was one: the form POST succeeded and returned
  `x-action-redirect: /api/auth/signin/github`, so the action, the CSP and `form-action 'self'`
  were all fine. The failure was inside Auth.js's own handler, which bounced back to
  `/sign-in?error=Configuration`. That narrowed six candidate causes to one in a single response.

- **Fix**: restored `trustHost: true`, with a comment that now says what it is _not_ — not blanket
  trust of a client-supplied `Host`, because the platform sets the forwarded value — so the next
  review does not reopen it. `AUTH_URL` stays: harmless, and it does pin the advertised URL.

- **Lesson**: two, and the second is the general one.

  **A recommendation can be correct in general and wrong for the platform.** The review's threat
  model — a forged `Host` steering an OAuth callback — is real on a bare Node server exposed
  directly. Here the proxy is what makes the unconditional value safe. The finding was accepted as
  a defect without checking whether its premise held for this deployment, which is the same shape
  as an earlier note in this file: a report can be accurate about the code and wrong about the
  project.

  **Anything gated on `VERCEL_ENV === "production"` has no rehearsal.** Preview deliberately takes
  the other branch, so the production path is unexercised until it is live, and no amount of CI
  changes that. Such a change needs either a way to force the production branch in a preview, or
  the acceptance that it ships untested — stated out loud, not assumed away.

## A finding that lost its second option in transcription

- **Issue**: an outside review raised the unused GIN full-text index on `chunks`, and offered
  **two** acceptable resolutions: "Either drop it in a migration and note that re-adding it is one
  statement, **or** add a line to ADR 021 saying it is deliberately pre-built." What reached
  `docs/backlog.md` was the first option as a directive, plus a sentence the review never wrote —
  "an index nobody reads is the clearest possible waste" — and a ranking of **first of six** on the
  grounds that it was the smallest.

- **Cause**: the distortion happened in the paraphrase, not in the review. The review's own factual
  claim is that "ADR 021 is explicit that nothing queries it", which is a misreading of one clause;
  ADR 021 actually says the index is "unused by the product **and exercised by the evaluation**" —
  `pnpm eval:retrieval` issues the query the index exists for, through `retrieveLexical`. But the
  review had already priced its own finding correctly by leaving the keep-and-document path open,
  and the backlog entry closed it. Everything in that entry that sounds most confident is the part
  that came from nowhere.

- **What was and was not verified**: ADR 021's write-cost argument stands as written — ingestion is
  one ~1.8s embedding call for a 51-page PDF, so a GIN insert beside it does not show, and its
  Consequences section already calls the retained index "a real cost and a deliberate one". Not
  verified: whether the planner actually chooses the index at 51 chunks, which at that row count it
  very likely does not. That does not change the decision, and it does mean "the eval uses the
  index" is a claim about the query, not about a measured plan.

- **Fix**: no migration. The backlog entry now carries both of the review's options and says which
  was taken and why, plus the conditions that would reopen it. ADR 021 is unamended: the review's
  suggested wording — pre-built "for the reranking work" — would have been a false reason, since a
  reranker over the top _k_ does not read a full-text index.

- **Lesson**: **a finding survives being transcribed only if its alternatives survive with it.** A
  review that says "either A or B" becomes an instruction to do A the moment it is summarized into
  a task list, because task lists hold actions and not choices. The expensive findings in this
  review kept their nuance — a missing `workspace_id` was argued against the code before being
  accepted — while the cheap one lost its second option and gained a rhetorical flourish, precisely
  because a one-line migration does not feel like it needs a defense. The cost of _checking_ a
  finding is unrelated to the cost of acting on it. The prior entry here says a report can be
  accurate about the code and wrong about the project; this one is narrower and less flattering —
  the report was fine, and the summary of it was not.

## A test whose central assertion was a race with the runtime

- **Issue**: proving that an oversized upload is refused _without being buffered_ needs an
  assertion about what the route did **not** do. The obvious construction is a request whose body
  throws when read — give it a `ReadableStream` whose `pull()` sets a flag, then assert the flag is
  false. It passed. Run as part of the full integration suite, it failed with
  `expected true to be false`.

- **Cause**: **undici pulls a stream request body a tick after the `Request` is constructed**,
  whether or not anything consumes it. Measured directly:

  ```
  immediately after construction: false
  after a tick:                   true
  ```

  So the flag flips on its own. Alone, the assertion ran before that tick and passed; in a longer
  run, ordinary async work let the tick land first. The test was not measuring the route — it was
  measuring which of two unrelated things happened first.

- **Why the status code was not a fallback either**: without the precheck the route answers
  **400**, not 200 — `formData()` rejects on a body it cannot parse as multipart, and the handler
  catches it. So `expect(413)` does fail without the fix, but for a reason that has nothing to do
  with buffering. A red test can be right about the outcome and silent about the claim.

- **Fix**: assert the negative directly. Build the request with only a `content-length` header and
  no body at all, replace `formData` with `vi.fn()`, and assert it was never called. Nothing is
  timing-dependent, and the assertion now states the actual requirement — _the route must not call
  `formData()`_ — rather than a proxy for it. It fails without the precheck with
  `expected "vi.fn()" to not be called at all, but actually been called 1 times`.

- **Lesson**: **an assertion about something not happening needs a clock-free way to observe it.**
  The flag-and-throw pattern reads like a trap and is really a stopwatch: it asks whether the
  runtime got there before the assertion did. Spying the call is the same intent without the race.
  The tell was available and was ignored — a test that passes in isolation and fails in a suite is
  reporting a shared clock or shared state, and the first question is which, not "flaky".

## A throttle that spent its interval on work that failed

- **Issue**: gating two housekeeping sweeps behind `atMostEvery` turned a two-second poll from
  60 writes a minute into one. Review found three things wrong with how, and they share a root.

- **The gate advanced before the work ran.** `if (isDue()) await sweep()` claims the interval,
  then does the thing. If the sweep throws — Neon dropping a connection is the ordinary case —
  the window is spent and the sweep is skipped until the next one. Worse than it sounds here:
  `GET /documents` is only polled while a document is `queued` or `processing`, so "the next
  window" can be the next upload rather than the next minute.

- **The name invited the misuse.** `staleSweepIsDue()` reads as a predicate and mutates on call.
  The doc comment said so; the name is what a reader sees at the call site. Any later refactor
  that reads it twice — a log line, an early return, hoisting it into a precondition — disables
  the sweep silently, and the route test would still see exactly one call.

- **Fix**: the gate takes the work. `atMostEvery(60_000)(failStaleProcessing)` runs it, advances
  the interval **only on success**, and returns whether it ran. One change removes both problems:
  the interval cannot be claimed without doing the work, and there is no predicate to read twice.
  It also moved to `performance.now()`, which is monotonic — `Date.now()` going backwards over an
  NTP step would leave the deadline in the future and hold the gate shut for the length of the
  jump.

- **The test was order-dependent and hid it.** `mockClear()` reset the spy but not the
  module-level gate, so "five polls, one sweep" only passed because it was the first `GET` in the
  file; anything added above it would fail as _the throttle is broken_. The test owns an injected
  clock now. First attempt at that was wrong too — resetting the clock to zero **shuts** a gate
  holding a deadline rather than opening it, so it moves forward instead. Verified by inserting
  an earlier `GET` and re-running.

- **Lesson**: **an API shaped as a question will be answered twice.** `isDue()` and
  `run(work)` express the same policy, but only one of them can be misused by a refactor that
  looks harmless, and only one can distinguish "the work happened" from "we decided it should".
  The check-then-act split is where the failure lives — a throttle that cannot separate deciding
  from doing cannot get the failure case wrong.

## The same transcription failure, twice, in the same list

- **Issue**: a review flagged that chat tokens might go unrecorded when a reader closes the tab.
  Its own words: `onFinish` is "**not guaranteed** to run"; it "could not verify this against the
  installed SDK ... treat it as _worth confirming_ rather than confirmed"; and, concretely,
  "**Verify:** an integration test that aborts the fetch after the first byte and then asserts a
  `chat` usage row exists."

  What reached the backlog was "`onFinish` **never fires** on an aborted stream, so the provider
  was paid and the limiter never learned", with an action to record on abort.

- **What the measurement says**: it fires on a stream canceled mid-flight, writing both the usage
  row and the complete turn. Not "full usage" — the fake model zeroes its token counts by design,
  so no test here can check a total, and review caught that phrasing overclaiming in the very
  entry about overclaiming. The
  reason is an absence — `streamText` is never given an `abortSignal`, so a client disconnect does
  not stop generation. There was no defect.

- **Why the first probe was worthless**: canceling the route's stream showed usage recorded, but
  the project's fake model had `chunkDelayInMs: 0`, so the stream had already finished before the
  cancel. A probe against a fixture that cannot exhibit the condition is not evidence either way.
  `fakeChatModel` now takes a delay, so the slow case is reproducible in CI rather than in a
  scratch file — the first draft of this note cited a measurement nothing in the repo could
  repeat, which is the same failure the note is about.

- **This is the second time.** The entry above about the GIN index is the same failure: a review
  offered "either drop it or record that it is deliberate", and the backlog kept only the first
  half as a directive. Here a hedge became a fact and "confirm this" became "fix this". Both times
  the summary was more confident than the source, and both times the confidence pointed at work
  that was not needed.

- **Three things were lost in one paragraph**, which is what makes it a pattern rather than a slip:
  the uncertainty, the experiment that would have resolved it in ten minutes, and two side facts —
  that `persist` is affected as well as the usage row, and that the caps survive regardless because
  the embedding row is written before the stream opens.

- **Fix**: no production change. An integration test pins the behavior, and `route.ts` now says
  the missing `abortSignal` is deliberate — forwarding `request.signal` is the obvious improvement
  and is exactly what would introduce the reported bug.

- **And the first version of that test was vacuous**, which review caught. It canceled the
  _response body_ reader, and canceling a body leaves `request.signal.aborted` false — so adding
  `abortSignal: request.signal` would have left it green while production lost the row on every
  disconnect. A test named for a regression it cannot detect is worse than none, because it
  answers the question a future engineer actually asks. It now aborts an `AbortController` passed
  into the request, and was checked by making the change it guards against: `expected +0 to be 1`.

- **Lesson**: **hedged language in a review is data, not padding.** "Not guaranteed", "worth
  confirming", "I could not verify" are the author telling you where the evidence stops, and they
  are the first thing lost when a finding is compressed into a task. A backlog entry that reads
  more confidently than its source has been edited into a claim nobody made. Where a review names
  the experiment, run it before writing the entry — that is cheaper than the entry.

## One class change, three stale artifacts, and a grep that could not see two of them

- **Issue**: bumping the citation highlight from `bg-primary/20` to `bg-primary/30` and adding an
  underline was four tokens in one `className`. It invalidated three things elsewhere, none of
  them code, so nothing could fail: **ADR 023**, which named `bg-primary/20` in three places and
  carried a contrast table measured at that alpha; and **two README screenshots**, which show the
  panel with the old tint and no underline.

- **And the refactor beside it missed two of its own call sites.** Extracting the page gutter
  converted twelve, and the grep that verified it searched for the literal
  `mx-auto w-full max-w-`. Two sites are written `mx-auto flex w-full max-w-…` — a class in the middle — so the
  check could not match them however many times it was run. One of the two sat thirty lines above
  a block the same commit had converted.

- **What the check was actually doing.** Confirming, not testing. It could return "clean" whether
  or not the work was complete, because the pattern it searched for was narrower than the pattern
  the code uses. A verification that cannot produce a counterexample is a restatement of the
  claim — and this is the third time in a fortnight: the throwing-stream test that measured a
  clock, the contrast computed from `--card` when the panel paints `--background`, and now this.

- **Fix**: both sites converted, and re-verified with `mx-auto[^"]*max-w-[0-9a-z]+[^"]*px-3` —
  fourteen call sites, zero raw gutters. ADR 023 gained an `↳ Amended` block rather than an edit,
  so the `/20` measurement stays on the record as what was true when the decision was made. The
  screenshots were regenerated, and `answer.png` came back **byte-identical**, which is the
  evidence that only the panel changed.

- **Lesson**: **a change to something visual has a blast radius made entirely of things that
  cannot fail.** No test asserts that an ADR describes the current class, or that a screenshot
  shows the current UI, and no reviewer reads a PNG. The habit worth keeping is to ask, of any
  visual change, _what recorded a measurement of this_ — because the answer is usually a document
  and an image, and both go quietly wrong.

  For the grep: **write the check to find counterexamples, then confirm it can.** Searching for a
  literal you already know is present tests nothing. Had the pattern been run against the file
  before the refactor and returned fourteen, twelve would have been visibly short.

## Four tested files that no user could reach

- **Issue**: the plan for local mode's first slice listed "capability detection **and the mode
  toggle**", so both were built — a `citeseek_mode` cookie, a `modeFromCookie` parser with four
  fallback tests, and a server action to set it, all modeled on the theme cookie in ADR 018.
  Everything passed. Nothing used it. Local inference does not exist until slice 6, so the cookie
  recorded a preference that no code read and a toggle would have switched between one option and
  the same option.

- **Why it survived to the point of review**: every signal was green. The tests were real tests
  of real behavior — `""`, `"LOCAL"` and `"../../etc"` all fall back to `cloud`, and they do. Type
  checking, linting and the build have nothing to say about correct code that is never called.
  The plan said to build it, and a plan is the one artifact that sounds like a requirement.

- **The precedent that named it**: [ADR 016](decisions/016-workspace-membership-deferred.md)
  rejected a `role` column whose only production value would be `owner` — a branch no user can
  reach, carrying the cost of being maintained and the risk of being trusted. A preference nobody
  honors is the same object with a different shape.

- **Fix**: `lib/local/mode.ts`, its test and `lib/local/actions.ts` deleted; the cookie ships in
  the slice that reads it. ADR 027 records the cut in its consequences, so the reasoning survives
  the deletion rather than being rediscovered.

- **Lesson**: **a plan is a hypothesis about the order of work, not a specification.** Written
  before slice 1 existed, it grouped the cookie with detection because they are both "the toggle
  feature" — a grouping that stops making sense the moment you notice one half has no counterpart
  to switch to. The question that catches this is not "does it work" but **"what breaks if I
  delete it"**, and the honest answer here was: four files, and nothing else.

## A library that hangs, and two confident wrong answers, 11 August 2026

- **Issue**: local ingestion was built around a Web Worker, so parsing would not block the
  page. Word, Markdown and plain text parsed correctly. PDF did not: `unpdf` inside the
  worker **neither resolved nor threw**. The upload sat on "Parsing…" forever.

- **Every signal was green.** All worker chunks loaded 200. The browser console was empty.
  An `unhandledrejection` listener added inside the worker never fired. There was no error
  to read because there was no error — the promise simply never settled, and `try/catch`
  has nothing to say about code that stops rather than fails.

- **Two hypotheses, both confidently wrong.** First: the CSP. `/local` gets
  `'wasm-unsafe-eval'` but not `'unsafe-eval'`, and PDF.js is known to use `eval` on some
  paths — a tidy story that also explained why mammoth was unaffected. It failed identically
  under `pnpm dev`, which _does_ carry `'unsafe-eval'`. Second: the worker itself. Also
  wrong — Word parses in that same worker. What settled it was replacing the worker with a
  main-thread parse: all five ingest specs passed immediately. Each test cost about a minute
  and eliminated a whole branch, which is the argument for running the cheap one before
  reasoning further.

- **Fix**: parse on the main thread and delete the worker rather than keep it for the three
  formats it handled — that would have been a runtime branch on file type with PDF still
  broken. **Then measure, because "moved it to the main thread" invites the obvious
  objection.** Upload to rendered result: ~0.40s for a 2-page PDF, ~0.43s for a 51-page one.
  Identical, so the cost is the one-off `import("unpdf")` rather than parsing, and the worker
  had been guarding a stall that does not exist at this size. ADR 030.

- **A real defect the suite caught on its own**: the visually-hidden file input had no
  accessible name. The `/local` axe sweep written in an earlier slice failed with "Form
  elements must have labels", impact critical, in both themes — no new test required.

- **Lesson**: **the absence of an error is not evidence of success, and an instrument can be
  the thing that is silent.** Playwright's `page.on("console")` does not receive worker
  output, and that silence was taken as "no error occurred" for several runs. Before concluding
  that nothing went wrong, confirm the instrument can see the place the work is happening.
  Second: when a fix moves work somewhere slower, measure before writing the apology — the
  number here removed the tradeoff entirely rather than quantifying it.

## Comments that lost their own subject, 11 August 2026

- **Issue**: four comments in the local-mode code were missing the identifiers they
  existed to name. `content-security-policy.ts` read "the file URL on redirects to a
  regional CDN ( here), and a redirect target is checked against in its own right" — in the
  file that _is_ the CSP seam, naming none of the three things it was written to name.
  `local-data-controls.tsx` read "— on a disabled button is a no-op". Two of the four were
  already merged.

- **Cause**: writing them through `node -e "...backtick..."` inside a double-quoted bash
  string. The shell reads a backtick pair as command substitution, runs
  `` `focus()` `` as a command, and splices the empty output in. Every affected comment
  used backticks around an identifier, which is exactly the house style.

- **Why nothing caught it**: Prettier reformats comments and does not read them; ESLint does
  not lint prose; the tests pass either way. A comment is the one artifact in the repo with
  no automated reader at all, so a corruption that would be obvious in code is invisible here
  until a human reads the line.

- **Fix**: all four rewritten through the editor rather than the shell. The rule going
  forward is that anything containing backticks, `$`, or `!` is written with an editing tool,
  never interpolated through a shell string.

- **Lesson**: **the tool that writes a file is part of its correctness.** `node -e` was picked
  for speed on multi-line edits and it silently degraded the one thing in the diff that no
  linter, formatter or test inspects. Worth a grep before any commit that touched comments
  through a shell: `grep -rn "[a-z,)] \{2,\}[a-z(]"` over comment lines finds the swallowed
  identifiers, because the removed text leaves a double space behind.

## A comment that argued for the defect it was written to prevent, 12 August 2026

- **Issue**: `local-workspace.tsx` passes a refresh token to `LocalDataControls` as a prop.
  The comment above it said "Keyed so a finished ingest remounts the panel and it re-reads
  the store." Nothing is keyed and nothing remounts — but the comment it replaced had said
  the opposite, and said why: a `key` would recreate the `role="status"` region, and a live
  region that is absent at the moment the count changes announces nothing. That region is
  the only confirmation a screen reader gets that **Delete everything** worked.

- **Cause**: the slice moved the chat into this file and rewrote the surrounding comment from
  the code as it read at that moment. `refreshToken={ingested}` does look like a remount
  trigger; the reason it is not one is invisible from this file, which is exactly why the
  original comment existed.

- **Why nothing caught it**: the same blind spot as the swallowed identifiers above, one
  level up. Formatters and linters do not read prose, and here the tests could not help
  either — the code was correct, so every check passed while the diff shipped an argument
  for breaking it. The next reader "simplifying" the prop into a `key` would have been
  following the file's own instructions.

- **Fix**: the original comment restored verbatim.

- **Lesson**: **a comment in the "defect this prevents" category is load-bearing, and
  rewriting it from the current code cannot reconstruct it.** The code shows what is done;
  only the comment holds what was tried and rejected. When a diff touches one of these,
  the check is not "is the new sentence true" — this one nearly was — but "does it still
  name the thing that must not happen." If the rationale is not recoverable from the diff
  under review, the comment is not editable from the diff under review either.

## A green gate that proved the mock, 12 August 2026

Review of the merged local-answering branch found eight defects, seven of them in code that
branch had just written, and the gate had passed all of it: format, lint, typecheck, 668 unit
tests, 117 E2E and a production build, green.

- **Issue**: three of the seven were the same mistake in different clothes — a test that
  asserted our own stand-in rather than the library. `loadChatModel` passed no `device`, so
  transformers.js used its browser default of `wasm` while `WebGpuGate` refused the feature
  to anyone without an adapter; the progress filter kept the per-file `progress` event
  instead of the aggregate `progress_total` the library emits alongside it, so the readout
  hit 100% on a 4 KB config file; and `generateLocally` was covered by a mocked pipeline that
  echoed whatever it was handed. Each test passed because it described what our code sent,
  and nothing described what the library did with it.

- **Cause**: the mock was written from our side of the boundary. `vi.mock` of
  `@huggingface/transformers` is a fixture of _our expectations_ — and where the library
  wraps the callback we pass (`DefaultProgressCallback`, undocumented in the published
  types), our expectations were simply wrong. A mock cannot disagree with you.

- **Fix**: assert the arguments actually handed to `pipeline` — `device`, and which status
  the filter keeps — rather than only the shape of what comes back. The two-line check that
  `pipeline` was called with `{ device: "webgpu" }` is worth more than the four tests around
  it, because it is the only one that could have failed.

- **A separate one worth naming**: `text` became a required field on `LocalDocument` while
  `DATABASE_VERSION` stayed at 1. IndexedDB has no schema to reject the write, so documents
  from the previous release keep `status: "ready"`, retrieve, get cited — and only then does
  the panel report the passage missing. A schemaless store makes a migration look free, and
  the tests all ran against a database created fresh at the current version, which is the one
  case the defect cannot occur in.

- **Lesson**: **the tests you write against a boundary you control test the boundary, not
  what is past it.** Before trusting a suite over an integration, ask which assertion would
  fail if the library changed its behavior underneath — if the answer is none, the suite is
  measuring the mock. And for anything persisted, write the fixture at the _old_ version:
  every test that builds its store fresh is blind to migrations by construction.

## The bug that needed a person, 12 August 2026

- **Issue**: the local model's worked example was sent as `user`/`assistant` turns before the
  question. A model does not read those as an illustration; it reads them as things that were
  said. Typing `cite` returned "The passage [1] says the office closes at six" — the example's
  own user turn — with a marker that **resolved**, so the chip opened a real paragraph of the
  reader's CV. A fabricated claim wearing a working citation, reachable in one word, and
  deterministic under `do_sample: false`.

- **What every layer of review missed, in order.** The gate was green throughout: format,
  lint, typecheck, 683 unit tests, 117 E2E, production build. `/code-review` read the diff and
  found seven other defects without flagging this one. The tooling wrote the example, noted the
  leak risk while writing it, judged it low because the text began with "Example.", and moved on.
  None of that was going to catch it.

- **Why the tests could not.** Two reasons, and the second is the interesting one. The suite
  fakes the generator so CI never downloads 756 MB, so nothing in it watches a real model read a
  real prompt. But the deeper problem is that the tests asserted the example was _present_ and
  its marker looked right — they described what we sent. They would have passed at full green
  no matter how badly the model answered out of it.

- **Fix**: the example moves into the system prompt and is built from the retrieved passage, so
  a parroting model quotes the reader's own document (ADR 035). The guard is an assertion about
  **shape**: the message array holds exactly the system prompt and the question. A leak cannot
  satisfy that.

- **Lesson**: **assert the shape of what leaves your process, not just its contents.** Content
  assertions encode what you meant; shape assertions encode what is structurally possible. Here
  the difference was "the example is in the prompt" — true, and useless — against "nothing but
  the system prompt and the question is in the array", which is the property that was violated.
  When something must never be true, find the assertion a bug cannot pass.

- **Second lesson, for the README rather than the code.** The same session showed three guards
  firing on real content — an invented marker left inert, model-emitted markdown links rendered
  anchorless, a grounded example quoting the reader — and every one of them looked like
  breakage. The reader who reported "that citation is not clickable" was the person who wrote
  the rule making it unclickable. A safety property that communicates nothing gets read as a
  defect and eventually gets "fixed".

## A guard that checked one of the two variables its code reads, 17 August 2026

- **Issue found**: `assertDisposableDatabase` refuses to let the integration suite run against a
  database it may not truncate. It checked `DATABASE_URL`. It did not check
  `DATABASE_URL_UNPOOLED` — and `retrieve.integration.test.ts` builds its forced-plan connection
  from `DATABASE_URL_UNPOOLED ?? DATABASE_URL`, because a pooler rejects the startup options that
  test needs to force an HNSW-first plan. So a local `DATABASE_URL` beside a remote unpooled one
  passed the guard and then queried the remote database anyway.

- **How it surfaced**: not as a warning. The test returned `[]` and failed on an assertion about
  retrieval, which reads exactly like a product bug in the vector search. The connection was
  never mentioned. Only the fact that the same test had passed an hour earlier, on the same
  commit, made the environment the suspect instead of the code.

- **Fix**: the guard iterates every variable the suite can resolve a connection from, and its
  message names _which_ one is at fault rather than only the host. A test now covers the exact
  combination that slipped through — local pooled, remote unpooled — which is the counterexample
  the first version could not produce.

- **Lesson**: this is the repo's own note about `db:*` commands ("overriding one variable out of
  two", `DATABASE_URL_UNPOOLED ?? DATABASE_URL`) reappearing **inside the guard written to stop
  it**. The rule was known, written down, and applied to the commands; it was not applied to the
  check itself. **A guard has to cover every variable the guarded code can read, not the one the
  author was thinking about** — enumerate the fallback chain, do not name a variable.

- **Second lesson**: the guard was written and shipped in the same hour as a note claiming it
  closed this hazard class. It closed one member of it. `docs/backlog.md` already carries the
  older version of this observation — "a guard is shaped like the bug that produced it, and the
  next bug in the same family walks straight past it" — and this is that sentence happening to
  the guard that quoted it.

## A guard configured for a suite that does not exist, 17 August 2026

- **Issue found**: the document cap shipped with `PLAN_LIMITS: "off"` added to
  `playwright.config.ts`, carrying the comment "the signed-in suite shares one workspace, so a
  third upload anywhere would strand every spec after it." Every clause of that is false. There is
  no signed-in suite: GitHub OAuth cannot be driven from a browser test, so every spec runs as a
  guest against the demo — which is read-only for everyone, and whose conversations are never
  stored. The only upload in the whole suite is `/local`, which never reaches the server.

- **How it was caught**: not by review of the setting, which reads perfectly plausibly. By trying
  to write the next slice's E2E test and discovering there was no way to reach a signed-in
  workspace to hit the cap from. The question "why can't I test this?" is what exposed that the
  opt-out was protecting against nothing.

- **Fix**: the setting is gone. `PLAN_LIMITS=off` still exists in `resolvePlanLimits` and is unit
  tested; nothing sets it. The reason the caps have no E2E, and the trigger for revisiting, are in
  `docs/backlog.md`.

- **Lesson**: **the `USAGE_LIMITS` precedent was copied without checking that its premise
  transferred.** That one is real and measured — flipping it to production thresholds fails 6 of 7
  chat specs, and it is keyed on an IP address the whole suite shares. The stock caps are keyed on
  a workspace no spec can write to. Same shape of setting, opposite facts. Copying a neighbouring
  pattern is usually right and is exactly why it needs the same evidence the original had.

- **Second lesson, and the one that generalizes**: an unnecessary opt-out is not harmless. It is
  configuration that will silently swallow a real breach the day someone adds the authenticated
  spec — and its comment would have kept explaining why that was fine. This project's own file
  already says it: **a verification that cannot produce a counterexample is a restatement of the
  claim.** A limiter turned off in the only environment that could exercise it produces no
  counterexamples by construction.

## A destructive test helper with an implicit target, 17 August 2026

- **Issue found**: `pnpm test:integration` takes its database from `DATABASE_URL`, which
  `vitest.integration.config.ts` reads out of `.env.local` — the file that points a laptop at
  Neon. The suite calls `clearUsageEvents`, which is `db.delete(usageEvents)`: every row, no
  prefix, no scope. Correct against CI's throwaway container, and against a real database it
  empties the table behind the usage dashboard and the rate limiter.

- **How it was caught**: by needing to run the suite on a machine with no Docker and checking what
  `DATABASE_URL` actually resolved to before running it. Nothing about the command names its
  target, which is the whole defect.

- **Fix**: `assertDisposableDatabase` throws in the config, before any worker forks, unless the
  host is loopback or `INTEGRATION_DB_IS_DISPOSABLE=yes`. CI needs no exemption — a service
  container is port-mapped, so it is already loopback there. **The guard's first run refused a
  real Neon host**, which is the second time in this project a guard has opened by finding the
  failure rather than preventing it.

- **Lesson**: **the danger is not the destructive helper, it is that its target is implicit.**
  `clearUsageEvents` is right to be unscoped and its comment defends that well. What was missing
  was any statement of which database the command was entitled to do it to. `db:seed` already had
  this seatbelt in `SEED_HOST`; the integration harness was the one path without it, and the
  fourth instance of this project confusing one database for another.

- **Naming note**: the escape hatch is `INTEGRATION_DB_IS_DISPOSABLE`, not `ALLOW_REMOTE_DB`.
  The variable should state the claim that has to be true, not the restriction being lifted —
  someone setting the second is bypassing a check, someone setting the first is asserting a fact
  they can be held to.

## A parameter the server validated and the client never sent, 17 August 2026

- **Issue found**: `resolveChatForTurn` takes the conversation id the client is showing, validates
  it against workspace and user, and falls back to the most recent chat if it is stale. All of that
  worked. `chat-panel.tsx` constructed `new DefaultChatTransport({ api })` and never sent the id, so
  the fallback ran on every turn — and a message sent from an older conversation was written to
  whichever one was most recent. The transcript on screen and the one in the database diverged with
  nothing reporting it.

- **How it survived**: every test covering the parameter builds the request by hand, including one
  the tooling wrote days earlier, whose comment reads "Named explicitly: the fallback would return
  the most recent, not the full one." It described the seam accurately and did not notice the
  application never crossed it. The component's own tests replace `useChat` wholesale, so the
  transport was outside both sides' coverage.

- **Fix**: `prepareSendMessagesRequest` adds `{ chatId }`, and a test runs the real hook and real
  transport against a stubbed `fetch`, asserting what left the client. Reverting the one line turns
  two of its three cases red.

- **Lesson**: **a test that supplies an argument the application never supplies proves the
  parameter works, not that anything uses it.** Both halves were covered and the join was not, which
  is the shape to look for — when a value crosses a process boundary, something has to assert it
  arrived, not that each side would handle it correctly if it did.

- **Second lesson**: `prepareSendMessagesRequest` _replaces_ the request body rather than extending
  it, so adding a field is also the moment you can silently drop the transcript. The third test case
  exists for that and passes either way — a case that cannot fail today, kept because the edit that
  breaks it is the obvious one.

## Two statements where the cap needed one, 19 August 2026

- **Issue found**: the upload route counted documents, then inserted one — two statements with a
  4 MB body buffered in between and no transaction. Two uploads at 2 of 3 both read 2 and both
  write. Not a narrow window either: `UploadDropzone` hands a multi-file selection to `fetch` in a
  loop without awaiting, so selecting four files at once is the ordinary way to exceed the cap, not
  a contrived one.

- **How it survived**: the cap has integration tests and they all upload one document at a time,
  which is the only shape in which check-then-insert is correct. The early check is also genuinely
  useful — it refuses before 4 MB is buffered — and being useful made it look sufficient.

- **Fix**: `createQueuedDocumentUnless` counts and inserts inside one transaction, behind
  `select … from workspaces … for update`, so uploads to one workspace serialize and other
  workspaces are untouched. The early checks stay as an optimization; this one is the rule. The
  callback returns the refusal rather than a boolean, so the decision is made once under the lock
  and policy stays in the route beside the copy that explains it.

- **Measured**: the new test fires six concurrent uploads at a limit of three. With the lock, three
  are admitted and the table holds three. With the lock removed, **all six** are admitted — the
  race does not merely sometimes lose, it loses every time, because the six counts all resolve
  before any insert commits.

- **Lesson**: **a limit enforced by reading and then writing is not enforced.** The question to ask
  of any count-then-act is not "is the window small" but "what does the client do when it has three
  things to send" — here the answer was "sends them at once", which turns a theoretical race into
  the default path.

## Four bugs in one seam, 19 August 2026

- **Issue found**: an external review of `develop` against `main` before the 1.3.0 release found
  four bugs, and every one sat in a seam a refactor had just created. Moving the upload's `fetch`
  out of `UploadDropzone` and into `uploadToWorkspace` took the `try/catch` with it, so the
  component now called a stranger's function with no guard: a `send` that _rejected_ left a row on
  "Uploading…" forever, and Dismiss only renders once a row is rejected. The same refactor gave
  local mode the shared control, which advertises `multiple` — so dropping three files on `/local`
  produced one success and two refusals, for doing what the control invited. `LocalUpload`'s
  one-at-a-time flag was cleared at three exits and none of them a `finally`, so one throw jammed
  every later upload for the life of the tab. And the disposable-database guard called
  `new URL(url)` a second time _inside the message it was building_, so an unparseable
  `DATABASE_URL` died with `TypeError: Invalid URL` instead of the paragraph explaining the way
  out — taking the integration suite and the signed-in Playwright fixture with it.

- **How they survived**: each half was tested and the join was not. `disposable-database.test.ts`
  covered `isLoopbackDatabase("not-a-url")` and stopped exactly one function short of the caller
  that crashes. `upload-dropzone.test.tsx` passed a `send` that resolved `{ ok: false }` and never
  one that rejected. `local-ingest.spec.ts` uploads one file, so the multi-file path had no
  coverage at all. The reviewer's phrase for it is the right one: the bugs are in _the two places
  error handling moved between modules_.

- **Fix**: hostname parsed once and `continue` on failure; `try/finally` around the local ingest
  with the reset in the `finally`; `.catch()` on both the `send` call and the per-file head read,
  so one unreadable file no longer drops the rest of a selection; and a `multiple` prop that local
  mode sets to `false`, with the copy changing to "Drop a file here" alongside. Each fix has a test
  that fails without it — verified by reverting.

- **Lesson**: **moving code moves its error handling, and the seam is where nobody looks.** A
  refactor that "just relocates" a `try/catch` changes which side owns failure, and a component
  that starts taking a function as a prop has acquired a new failure mode it did not have when it
  called `fetch` itself. Worth asking of any extracted seam: what happens when the thing I now
  accept from a caller _rejects_ rather than returning the failure shape it expects?

## A test that pinned the ambiguity it should have caught, 20 August 2026

- **Issue found**: at the saved-message cap with three conversations, the refusal read "This
  conversation has reached its limit of 40 saved messages. You have used all your conversations
  too, so delete one before starting another." Two problems, and manual testing on the live URL
  found both. "Delete one" attaches to the nearest noun, which is _messages_ — and nothing deletes
  a message, so a reader goes looking for a control that does not exist. Worse, deleting was the
  wrong advice: `conversationsExhausted` counts conversations, not their messages, so the other
  two are usually still writable. The reader was being told to destroy something to reach an
  option they already had.

- **How it survived**: the unit test asserted `copy.detail` contains **"delete one"** — the exact
  phrase that was ambiguous. It passed for the whole life of the defect, and it would have failed
  if anyone had corrected the wording. A test written from the implementation rather than the
  requirement locks the implementation in place.

- **Fix**: "Continue one of your other conversations, or delete one to start a new one." The
  cheap action first, the destructive one second, and "conversations" is now the nearest noun so
  "delete one" cannot be read as a message. The test asserts both options are offered.

- **First correction**: the first attempt at this named the noun — "Delete a conversation in the
  list above" — and kept deletion as the only advice, which fixed the grammar and left the worse
  half in place. It took my pointing out that the other conversations were not full to see
  that the sentence was wrong about what the reader had to do, not merely about what it called it.

- **Lesson**: **assert the requirement, not the string.** `toContain("delete one")` looks like
  coverage and is really a snapshot of one phrasing; the question it should have been asking is
  "does this tell a reader something they can act on, and is it the cheapest thing that works?"
  A copy test that cannot fail when the copy is wrong is worse than no copy test, because it
  reports the wording as reviewed.

## A cost recorded as deliberate that was never priced, 20 August 2026

- **Issue found**: pressing "New conversation" reloaded the whole workspace — documents refetched,
  chat panel remounted, scroll lost. Reported three times. Each time the answer was that it is
  deliberate, and the backlog entry says so: `/c/new` is a form POST answering `303`, because the
  first version was a `GET` and Next prefetches `<Link>` targets in the viewport, so merely
  rendering the page created conversations. That reasoning is correct and the conclusion did not
  follow from it.

- **How it survived**: the entry recorded the cost as "no middle-click, no open-in-new-tab" and
  admitted, in its own last line, that the reload "was not recorded, which understates it". So the
  trade was written down with one side missing, and every later reading confirmed the decision
  against the incomplete version. A defect described as intentional stops being re-examined —
  which is the failure mode of a good decision log rather than a bad one.

- **Fix**: a Server Action. It is still a POST, so prefetchers, crawlers and tab-restore still
  cannot create anything; `redirect()` inside one navigates client-side; and the form still works
  without JavaScript, because Next posts it to the action endpoint. Nothing was traded away — the
  reload was never load-bearing, it was the shape of the tool. The route and its integration tests
  moved to `lib/chats/actions.ts`, keeping the guest, cap and at-zero cases.

- **Measured**, before and after, by counting `page.on("load")` and checking whether a value set
  on `window` survived the press: **1 document load and a wiped context, against 0 and a surviving
  one.**

- **Lesson**: **"deliberate" is a claim about a trade, and a trade needs both sides written down.**
  When a cost is recorded incompletely, the record starts defending the decision instead of
  describing it. A repeated report is evidence the price was wrong, not evidence the reporter
  forgot the reason.

## A reload removed, and the feedback removed with it, 20 August 2026

- **Issue found**: replacing the "New conversation" route handler with a Server Action deleted the
  page reload — measured, 1 document load against 0 — and deleted every indication that anything
  was happening. `NavigationProgress` counts a request only when its URL contains `_rsc=`, and a
  Server Action posts to the _current_ URL with a `Next-Action` header instead. While the control
  was a form POST, the browser's own loading indicator covered the wait; removing the document
  navigation removed that too. Measured with the action slowed to 1.2 s: the bar never appeared.

- **How it survived**: the change was verified against the thing it set out to fix. The probe
  counted `page.on("load")` and checked that a value on `window` survived — both of which
  improved — and neither could have noticed that the replacement was silent. Two Playwright tests
  cover the bar, and both drive `<Link>` navigations, so the new path had no coverage at all.

- **Fix**: read `Next-Action` alongside `_rsc=`, with a unit test that fails when the header check
  is removed. ADR 024 claimed "counting the requests covers all of them"; that was true until this
  change made it nearly true, and it is true again now.

- **Lesson**: **when a change removes a mechanism, ask what else was riding on it.** The document
  navigation was the defect; it was also, incidentally, the loading indicator. A measurement aimed
  at the defect confirms the defect is gone and says nothing about the passengers. The reviewer
  found it by reading what `NavigationProgress` matches on — not by running anything.

## Two id generators that never met in a test, 22 August 2026

- **Issue found**: editing a question worked once and then failed with "that question was not
  changed", reported from real use. `useChat` mints message ids in base62; `messages.id` is a
  `uuid` column filled by `defaultRandom()`. So a question **asked in the current session** carried
  an id the database had never seen, and `removeFromTurn`'s `isUuid` guard refused it before any
  query ran. Deleting had the same defect and the same silence. Only a full reload, which re-seeds
  the transcript from stored rows, made that turn addressable — which is why it looked intermittent
  rather than broken.

- **How it survived**: three layers of tests, none of which could see it. Every unit test stubs
  `useChat`, so ids came from fixtures and matched whatever the fixture said. Every integration
  test called `appendMessages` directly and read the ids back out of the database — always uuids.
  And the E2E seeded its transcript with `insert into messages`, so its ids were uuids too, which
  made an end-to-end test that exercised only server-minted ids look like end-to-end coverage.
  **Each layer sourced its ids from one generator and asked whether that generator agreed with
  itself.**

- **Fix**: mint the id where the message is created — `crypto.randomUUID()` on the client — and
  have the route store it, so one id names the turn on both sides. `appendMessages` accepts it only
  when it is a uuid and otherwise falls through to `defaultRandom()`, so local mode and any caller
  sending something else still gets a row rather than an error. The E2E now edits **twice** without
  a reload, which is the shortest sequence that crosses the seam; it fails on the second edit with
  the fix removed.

- **A wrong turn worth recording**: the first attempt passed `sendMessage({ text, messageId })`,
  reading the option as "use this id". It means the opposite — it names an **existing** message to
  replace — and throws `message with id … not found`. The type says `messageId?: string` on a
  variant where `text` is `never`, which reads as interchangeable and is not.

- **Lesson**: **when two sides of a seam each generate the same kind of value, a test that seeds
  both from one of them cannot see them disagree.** Coverage looked complete because every layer
  was internally consistent; the defect lived only where a client-minted value was consumed by the
  server, and nothing put those two together. The cheapest test that would have caught it is the
  one that repeats an operation without reloading — the second time is when the client's own value
  comes back around.

## A tiebreaker that was regenerated on every run, 22 August 2026

- **Issue**: `retrieveLexical` broke rank ties with `ORDER BY ts_rank_cd DESC, chunks.id ASC`, and
  `chunks.id` is `uuid().primaryKey().defaultRandom()`. The evaluation harness re-ingests the whole
  corpus on every run, so every chunk gets a new id and equal-ranked rows sort differently each
  time. The tiebreaker existed specifically to make two runs comparable, and did not.

- **How it surfaced**: a diff nobody could explain. A commit touching only `eval/` moved lexical
  recall@1 from 0.39 to 0.41 and recall@3 from 0.66 to 0.63 with `lexical.ts` untouched. Two
  documents were already downstream of the wrong numbers — `README.md` carried a table
  contradicting the `eval/report.md` it links to, and ADR 026 attributed a 0.53 → 0.52 move to a
  join-order change that had nothing to do with it.

- **How it survived**: the test written to prove the tiebreaker asserted the wrong things. It ran
  two queries against **one** ingest and compared them, which is stable under any tiebreaker, and
  asserted the ids came back sorted — true of `ORDER BY id` by construction. Neither assertion can
  tell "ordered by a stable key" from "ordered by a key regenerated each run".

- **Fix**: break ties on `documents.filename` then `chunks.chunkIndex`, both properties the
  document carries and identical after a re-ingest. The test now ingests identical content **twice**
  and compares the orders by filename and offset, since ids differ by definition. It fails against
  the old ordering while the two original assertions still pass.

- **Lesson**: **a sort key the database mints is not a deterministic sort key.** `defaultRandom()`
  reads as an implementation detail of the primary key right up until something orders by it. And a
  test for determinism has to cross the boundary the value is regenerated at — two queries inside
  one ingest cannot see a per-ingest value change.

## An evaluation set that could not fail, 22 August 2026

- **Issue**: five of the ten new follow-up cases expected the exact sentence that answers their own
  context turn. "and severity 2?" after "How quickly is a Severity 1 ticket answered?" expected
  _"30 minutes for Severity 1, two hours for"_ — one sentence in the fixture states both targets, so
  the passage the previous turn already retrieved scores the follow-up 1.00. Returning the previous
  turn's chunk unchanged is the failure the rewrite exists to fix, counted as a success.

- **Also**: two quotes were strict substrings of quotes in the golden set — `"five weeks' rent"`
  against `"The deposit is five weeks' rent"`. The existing guard checks a quote appears once in its
  fixture, which both do. Reword that sentence and the long quote fails loudly while the short one
  keeps matching a passage that no longer means what it was chosen for.

- **Fix**: rebuilt the set against one invariant — the expected passage must be one the context turn
  would not already have retrieved — and added a test that no quote in either set is contained by
  another. The mean stayed 0.70, but the composition changed enough to overturn the conclusion drawn
  from it: a follow-up carrying a discriminative term now fails ("in writing?", 0.00) and two
  carrying nothing succeed, so "worth three in ten, and only for the ones carrying nothing" was the
  converse of what the table showed.

- **Lesson**: **a test case that cannot fail still reports a number, and the number gets averaged.**
  For a retrieval set the question is not "is the expected passage correct?" but "could this case
  distinguish the thing being measured from doing nothing at all?"

## Forty-five route tests, none of which had a conversation, 23 August 2026

- **Issue**: the follow-up rewrite calls `generateText`. `fake-chat-model.ts` implements only
  `doStream`, so in local development every follow-up threw inside the route and the reader got
  "the answer failed" where a refusal belonged. Found by hand on the first try, in under a minute.

- **How it survived**: `postChat`, the helper all forty-five route tests go through, hardcodes a
  **single-message** body. The rewrite refuses to run on a first message — there is no earlier turn
  to recover a subject from — so no test in the suite could reach the branch. Coverage was not the
  gap; the harness had one shape and the bug lived in the other.

- **Fix**: two, at different depths. `rewriteQuestion` catches provider errors and returns `null`,
  because the turn it runs on has already failed to retrieve and an escaping error converts a
  refusal into a broken stream. And the fake gained a `doGenerate`, since "the model" is not only
  ever streamed. A `postConversation` helper now posts real transcripts, and two tests use it: one
  that a rewritten follow-up finding nothing still refuses, one that a rewrite which does retrieve
  reports what it searched for.

- **Lesson**: **a test helper that only builds one shape of input is a ceiling on what the suite
  can find.** Forty-five tests through `postChat` looked like coverage of the route; they were
  coverage of one request shape. Worth asking of any shared fixture: what input can this helper not
  express, and what branch does that make unreachable?

## A data part written before the message it belongs to, 23 August 2026

- **Issue**: the rewritten question rendered **twice** — once above an empty assistant bubble, once
  above the answer. Found by hand on the second manual pass, minutes after the first bug.

- **Cause**: `writer.write({ type: "data-searchedFor" })` runs in `execute`, before
  `writer.merge(toUIMessageStream(...))`. The wire order is
  `data-sources | data-searchedFor | start | text-start | …`, so both data parts arrive ahead of the
  `start` that opens the assistant message. The client builds one message from the parts and a
  second from `start`.

- **How it hid for months**: `data-sources` has always done this. A message holding only a source
  list renders no visible text, so the extra bubble was invisible. The first thing put there that a
  reader could see exposed a split that predates it.

- **Fix**: `messageMetadata` on `toUIMessageStream`, which rides on the `start` chunk and therefore
  cannot attach to any message but the one carrying the text. `to-ui-messages` sets the same
  metadata on reload, so a restored turn and a streamed turn stay identical.

- **How the tests missed it**: every client test stubs `useChat` — reasonably, since it owns a
  network connection — so nothing in the suite assembles messages from a real stream. The route
  tests asserted the part was _in_ the stream, which it was. Neither layer could see that the parts
  landed on two different messages. What found it was reading the chunk sequence in wire order.

- **Lesson**: **ordering a stream for one consumer's needs can violate another's.** "Sources before
  text" is correct for citation resolution and wrong for message assembly, and the two constraints
  are invisible to each other. When a stream carries both content and framing, check which side of
  the message boundary each piece lands on — the wire order is the evidence, not the API's shape.

## A hedge word covering for a number that was not a limit, 25 August 2026

- **Issue**: the usage page's storage note read "One document holds about 273k of this — a larger
  file has to be split." My reading: it states a typical size where a maximum was meant. The
  reading was right, and the sentence was the smaller half.

- **The number was not a cap.** The rule the system enforces is `MAX_CHUNKS_PER_DOCUMENT = 600`;
  273k is that multiplied by a **measured average** of ~455 characters per passage. `CHUNK_MAX_CHARS`
  is 800, so a text-dense document can hold well over 273k and still pass. "No document may exceed
  273k" would have been false — which is why the original copy hedged, and why firming up the
  wording without checking would have shipped a confident inaccuracy.

- **The hedge was the tell.** "About" was doing two jobs: reading as _approximately this limit_
  while actually meaning _this is an average_. The vagueness was not a style problem to tighten; it
  was the sentence quietly declining to claim something it could not support.

- **Fix**: lead with the rule — "Each document is capped at 600 passages, about 273k of this" — so
  the cap is the passage count and the character figure is visibly derived. `MAX_CHARS_PER_DOCUMENT`
  now says "a typical size, not a ceiling" in its own comment, since it had the same error.

- **Found alongside**: the product disagreed with itself. The documents list says "passages"; the
  upload error said "chunks". A review of the release caught that the sweep was incomplete — the
  privacy page said both words in one sentence — and that nothing pinned either word in a test.
  Both are fixed; the incomplete sweep is the more useful half of the story.

- **Lesson**: **when a sentence needs a hedge to be true, ask what the hedge is hiding.** "About",
  "roughly", "up to" are worth a second look in copy that states a limit — they are where an
  approximation and an average look identical. And state the rule the system enforces rather than a
  figure derived from it: the derivation holds only while its assumption does, and nothing tells you
  when that stops being true.

## A documented command that had only ever run with an undocumented workaround, 25 August 2026

- **Issue**: the README said to measure the bundle with `pnpm perf:bundle /w`. I ran it and got
  `tsx scripts/measure-bundle.mts "W:/"` followed by `ECONNREFUSED ::1:3000`. Two faults in one line.

- **Cause**: Git Bash rewrites a leading slash into a drive letter before the argument reaches Node,
  so `/w` arrives as `W:/`. The tooling had hit this while writing the script, worked around it
  with `MSYS_NO_PATHCONV=1`, and then documented the command **without** the workaround — so the
  README described something it had never actually run. The script also needs `pnpm start` up,
  which nothing said.

- **Fix**: the argument is a name now, not a path — `pnpm perf:bundle workspace` — so there is
  nothing for the shell to rewrite, and an unknown name fails loudly instead of measuring the wrong
  page. No server gives `Nothing is answering on http://localhost:3000. Run \`pnpm build && pnpm
  start\` first.`

- **Lesson**: **a workaround you needed to run something is part of the instructions, not a detail
  of your setup.** The moment `MSYS_NO_PATHCONV=1` was typed, the command had two forms — the one
  that works and the one written down — and only the second one shipped.

## Repeating a filed claim without checking whether it was still true, 25 August 2026

- **Issue**: the tooling listed "regenerate the README screenshots — they have predated the branding
  since 10 August" as outstanding work. I pointed at `3c3e172`, "docs: regenerate the shots the
  branding invalidated", from 20 August. They had been done for five days.

- **Cause**: the tooling read it from an open `docs/backlog.md` entry and repeated it as current.
  The entry was accurate when written and nobody closed it, because closing an entry is a step
  with no failing test behind it.

- **Fix**: the entry is struck through with the commit that closed it — and carries a `↳` noting it
  went stale **again** at v1.4.0 for a different reason, since the composer changed shape.

- **Lesson**: **a backlog entry records a moment, not a state.** An open one is a claim about the
  past that looks like a claim about the present, and the gap grows silently because nothing fails
  when work is finished but unfiled. Check the commit log before repeating an entry as work to do.

## A verification that filtered out its own evidence, 25 August 2026

- **Issue**: the tooling reported that Zod's blocked `Function("")` probe "fires no
  `securitypolicyviolation` event", having loaded production in Playwright with a listener attached
  and seen nothing.

- **It fires.** Zod's own source says so three lines above the probe: "strict CSPs report the caught
  `new Function` as a `securitypolicyviolation` even though the throw is swallowed."

- **Cause**: its listener logged lines beginning `VIOLATION script-src …`, and its console filter
  matched `/content security policy|csp|refused to/i`. The filter excluded the handler's own output.
  The tooling then reported the silence as a finding.

- **How it came out**: I was skeptical because my DevTools showed a CSP error. My evidence
  actually pointed somewhere else — `content.js` is a browser extension, not our code — but the
  challenge was right even though the exhibit was not, and re-checking found the broken harness.

- **Lesson**: **an absence of evidence is worth nothing until the instrument is shown to detect a
  presence.** A filter, a grep, a matcher — anything narrowing what a check can see needs one known
  positive through it before "nothing found" means anything. Same shape as the E2E written that day
  which passed with the fix removed.

## The same fact stated twice, and only one copy updated, 25 August 2026

- **Issue**: three separate corrections in one day, all the same shape. The README's Lighthouse
  table gained a v1.4.0 row while the prose beneath still blamed a bundle the numbers had cleared.
  A commit fixing the layout shift left the README calling that fix "the open item" — caught when
  I asked whether the README belonged in the commit. And relabeling rows by version left
  `/` landing reading "30 July" beside `/w/[id]` reading "v1.4.0", which read, rightly, as
  "nobody has measured the landing page since July."

- **Cause**: a 669-line README states most numbers twice — once where they are measured and once
  where they are discussed. Editing the section you are in is the natural move and updates one copy.

- **Lesson**: **when a number moves, `grep` for it rather than editing the section you are looking
  at.** And a docs commit has the same bar as a code one: it should not land in a state where the
  document argues with itself. The check is cheap — read the paragraph _under_ the table you just
  changed.

## A conclusion drawn from a metric that could not see the thing, 26 August 2026

- **Issue**: `app/(app)/w/[workspaceId]/loading.tsx` was written up as costing about five Lighthouse
  points for nothing — measured locally, deleting it improved **every metric on the report**,
  including the zero layout shift the file was assumed to be holding. The write-up kept it anyway,
  on the argument that it was insurance against a cold database compute. I did not accept
  either half: _"I don't know about the idea of removing the loading.tsx, it feels wrong."_

- **Cause**: two faults stacked. The recommendation rested entirely on Lighthouse, and **Lighthouse
  as run here only ever performs a cold full-page load** — the CLI's navigation mode does not
  navigate, so a file whose entire value is
  feedback _during_ a navigation shows up as pure cost. And the reason given for keeping it was an
  argument rather than a measurement, which is the same failure the entry above it was correcting.

- **Fix**: measure the navigation. Entering the workspace from `/account` at 400 ms latency and 4×
  CPU, content appears at ~2,150 ms either way — but the destination commits at 460 ms with the
  boundary and **1,670 ms** without it. Five points for 1.2 s spent on the page the reader asked for
  rather than the one they left. Recorded as
  [ADR 045](decisions/045-what-the-loading-skeleton-buys.md) and guarded by an E2E that was
  falsified by deleting the file. The same run found that switching conversations never shows the
  skeleton at all, with the boundary or without it — a Suspense fallback fires on mount, and that
  boundary is already mounted. Nobody had looked.

- **Lesson**: **a tool's blind spot does not appear in its output.** Lighthouse reported honestly on
  everything it measures; the error was treating its scope as the scope of the question. Before
  acting on a measurement, say out loud what the tool never does — Lighthouse never navigates, axe
  never judges whether an affordance is discoverable, a unit test never crosses a process boundary.
  And the review with no numbers was right against the review with numbers, because it asked
  about the case the numbers omitted.

## The instrument that saw one thing and reported the absence of everything, 26 August 2026

- **Issue**: the measurement in the entry above was written up as showing that removing
  `loading.tsx` left a reader with **no feedback at all** for 1.7 s — "no URL change, no spinner, no
  repaint". Review pointed at `components/navigation-progress.tsx`, a shipped progress bar with its
  own ADR and its own E2E, and asked why a 1,670 ms navigation had not raised it.

- **Cause**: the harness watched for `[aria-busy="true"]` and nothing else, so it could only ever
  report on the skeleton. Measuring instead of arguing is the rule this project keeps relearning,
  and this is its failure mode: **a measurement is silent about what it was not pointed at, and
  reads as a statement about everything.** Worse, it happened while writing the entry above, which
  is the same failure one level up — a tool's blind spot rather than a probe's.

- **Fix**: re-measure with the bar instrumented. It rises at ~290 ms in both columns. The real trade
  is not feedback against none — it is 1.2 s on the destination against 1.2 s on the page left
  behind, under a bar either way. The decision to keep the file survived; the argument for it did
  not, and the ADR, README and backlog state it at that size rather than the flattering one. The
  conversation-switch entry needed the same correction, having been drafted from the same harness.

- **Lesson**: **when a measurement returns "nothing happened", the first suspect is the probe.** Say
  what the harness can see before quoting what it saw — a selector, a filter, a log grep. The
  positive result needs one known-good case through it too: had the harness been pointed at a
  navigation known to raise the bar, it would have failed loudly instead of confirming a story. The
  entry of 25 August about a verification that filtered out its own evidence is the same mistake,
  one day and one instrument apart.

## A guard test whose own premises could fail silently, 26 August 2026

- **Issue**: review of the skeleton guard found three ways it could fail while the app was fine, and
  one way it could pass while the app was broken. The visibility assertion kept the default 5 s
  expect timeout under 4× CPU throttling and 400 ms latency, against a navigation that measures
  ~2,150 ms locally — on a slower runner it fails at the heading and reads as "the skeleton
  regressed". The prefetch interception was an inverted allowlist, so a Next release that stops
  marking prefetches would warm the router cache and the click would never suspend. The route
  pattern `**/w/**` also matched the workspace chunks under `/_next/static/…/w/…`. And the observer
  accepted `[aria-busy="true"]` anywhere, so the first component to adopt it as a pending state
  would retire the guard without a word.

- **Cause**: every one of them is the test asserting a conclusion while assuming its own setup. The
  premise — throttled, un-prefetched, and looking at the skeleton specifically — was arranged and
  then trusted.

- **Fix**: an explicit 20 s timeout on the assertion (`test.slow()` raises the _test_ budget and
  does not touch expect timeouts, which is not obvious); every unmarked request to a `/w/` path
  recorded and asserted absent before the click, so a Next change that stops marking prefetches
  fails by name instead of blaming the skeleton; a pathname predicate instead of a glob; and
  `main[aria-busy="true"]`, which a component-level pending state cannot satisfy. A later round added
  the last premise: the observer lives in the document, so a click that reloads the page rather than
  navigating within it now fails as a reload instead of as a missing skeleton.

- **Lesson**: **a test that arranges a precondition should assert it, not assume it.** The
  interesting failure is not the one where the assertion goes red — it is the one where the setup
  quietly stopped working and the assertion answers a different question. Ask of any guard: what
  would make this pass without the thing it guards, and what would make it fail without the thing
  being broken? Both had answers here.

- **And re-falsify after every change to the guard, not once when it is written.** Hardening this
  one introduced a fresh way for it to pass while broken: seeding the observer with the DOM as
  found meant it could start from `/account`'s own loading skeleton, which is still on screen while
  the header link — rendered by a layout above that boundary — is already visible. With
  `loading.tsx` deleted the test then passed one run in three. Nothing in review or in a green
  suite would have shown that; deleting the file again did, in a minute.

- **And then the same question one level up: what _else_ satisfies the selector?** Two premises
  were still unasserted. `main[aria-busy="true"]` is rendered by five route skeletons, not one, so a
  boundary added at `app/(app)/` would keep this test green with `w/[workspaceId]/loading.tsx`
  deleted; it watches `main[data-workspace-skeleton]` now, which only that file renders. And
  extracting the observer into `e2e/watch-for.ts` moved the seeding into the helper, which quietly
  cost `navigation.spec.ts` the `false` start it used to hard-code — it asserts the bar is down
  before watching for it now, the same premise this test asserts about the skeleton. Narrowing a
  selector is not the same as naming the one thing you mean.

## Closing off the real fix with a sentence nobody had run, 26 August 2026

- **Issue**: the backlog entry on conversation switching said a deeper boundary was not an option —
  "a second `loading.tsx` deeper in the tree would not help: that boundary is mounted too, from the
  second navigation onward." Review disagreed with the mechanism, citing Next's `layout-router`:
  each `LoadingBoundary` is keyed by its router cache segment, so a boundary _below_ the changing
  segment gets a new key per `chatId` and does remount.

- **Cause**: the sentence generalised from a real measurement one level up. The boundary at
  `[workspaceId]` genuinely does not fire on a chat switch, and that was measured; "so a deeper one
  would not either" was reasoning dressed in the measurement's authority, in the entry whose own
  thesis is that arguments about this file have been wrong four times running.

- **Fix**: build it. A `loading.tsx` at `c/[chatId]` appears at 144–346 ms against a ~600 ms
  navigation, in four runs of five. The entry now says so, and presents the deeper boundary as the
  weaker of two options — it blanks a transcript the reader can still read — rather than as no
  option at all.

- **Lesson**: **a measured claim does not extend to its neighbours for free.** The dangerous shape is
  a paragraph that opens with a number and closes with an inference, because the number lends the
  inference a confidence it never earned. The tell is a sentence that rules something out: ruling in
  needs evidence and everyone knows it, while ruling out slips past as tidying up. Every option this
  project has closed by argument has had to be reopened.

## A reporter that unmounted before it could report, 27 August 2026

- **Issue**: switching conversations left every other row disabled — permanently. Found by me in
  the first manual click, against 21 unit tests, 198 integration tests and 150 E2E, all green.

- **Cause**: the pending flag comes from `useLinkStatus`, which reads the transition from the
  `<Link>` above it, so a probe component has to sit inside each row's link and report upward. That
  probe was rendered only on rows that were _not_ active — an optimization on the reasoning that the
  active row can never be pending, since its click is `preventDefault`ed. True, and beside the
  point: **the row being opened becomes the active row.** The probe unmounted at the moment the
  navigation completed, so it never fired the effect that reports `pending: false`, and the id it
  had set was never cleared.

- **Fix**: render the probe on every row. The skip bought nothing — the active row cannot enter a
  pending state anyway, which is the same fact that made it look safe to skip.

- **Lesson**: **a component that reports on a lifecycle has to outlive the lifecycle it reports on.**
  The shape to distrust is a render condition written in terms of the very state the child exists to
  observe, because the transition that matters is the one that changes the condition. Every test
  here rendered a fixed state and passed; catching it needed a rerender with a _different_
  `activeChatId`, which is the transition itself. A green suite that only ever asserts still frames
  says nothing about the moment between them.

## The flake that was a guard which had stopped guarding, 28 August 2026

- **Issue**: one unit test failed once, out of 886, and could not be reproduced in nineteen further
  runs. It was written up as an unidentified flake, and a junit reporter was added so the _next_
  sighting would name itself. The first failure after that landed named it immediately:
  `lib/usage/client-ip.test.ts > refuses to run without a secret rather than storing the address`.
  It was not a flake. It fails whenever `AUTH_SECRET` is set in the environment, and passes whenever
  it is not — deterministic in both directions.

- **Cause**: `hashClientIp(ip, secret = process.env.AUTH_SECRET)` takes the secret as a **defaulted
  parameter**, so `hashClientIp(ip, undefined)` does not mean "no secret" — it reads the environment.
  Every E2E command here exports `AUTH_SECRET`, so a shell that had just run one turned the guard
  green. The runs that failed and the runs that passed were in different shells, which is the whole
  of the apparent randomness.

- **Fix**: `vi.stubEnv("AUTH_SECRET", "")` in the test, so the condition it asserts is arranged
  rather than inherited. Falsified by reverting the stub and watching it go red again with the
  variable set.

- **Lesson**: **"cannot reproduce" is a claim about the harness, not about the defect.** Nineteen
  clean runs proved only that nineteen shells lacked a variable. Before calling something a flake,
  ask what differed between the run that failed and the runs that did not — and the environment is
  the difference nobody diffs, because it is the one thing not in the repository.

- **And the smaller one, which is the cheaper habit**: a default parameter reading global state
  means the explicit `undefined` a test passes is not the value the function sees. `f(x, undefined)`
  looks like it pins the argument and does the opposite.

## Blaming the model for a difference version control could explain, 31 August 2026

- **Issue**: an ADR claimed that greedy decoding is only approximately reproducible on WebGPU where
  it is byte-identical on the CPU. The evidence was two full runs of the browser harness whose
  transcripts differed: "every 1 year" in one, "every 1 years" in the other. Plausible — a GPU is
  free to reorder floating-point reductions — and wrong.

- **Cause**: the two artifacts had been edited between runs, and the tooling compared them
  without checking whether anything besides the model had touched them. Recovering both from
  dangling git blobs settled it in a minute: they differ in exactly two places, and the second is a
  double letter appearing in a word the model had misspelled. A generator does not produce the
  correct spelling and then acquire an extra letter, so the file with the odd spellings is raw.

- **The truth was the stronger claim.** Diffing the answer lines properly: all 32 identical across
  the two runs. Greedy decoding reproduces on WebGPU exactly as on the CPU, so a single run there
  is evidence — the opposite of what the ADR said, and better for it.

- **Fix**: the ADR records byte-identical runs; the quotes match the raw transcripts again; and the
  report generator now prints a line above them saying they are verbatim including the model's own
  spelling, because correcting that edits the evidence.

- **Lesson**: **before attributing a difference to the system under test, check what else could
  have produced it.** A property of GPU arithmetic got the blame when the repository had the answer
  in its object store. Two artifacts differing is not a measurement until you know nothing but the
  measurement changed.

- **And the design lesson underneath**: a file whose purpose is to record what something said is
  data, not prose, and it should say so on its face. Tidying a visible error is right everywhere
  else in a repository — so the artifact has to carry the warning rather than assume the reader
  knows it is an exception.

- **And the second-order one**: the tooling attributed a difference between two artifacts to the
  system under test without checking whether anything else had touched them. Version control had
  the answer the whole time.

## Deferring a bug because it was not ours to cause, 31 August 2026

- **Found by me**: the sign-in page's "Continue with GitHub" button gave no feedback. It starts
  a server action ending in an OAuth redirect, so the page sits unchanged for a cold function plus a
  hop, which reads as a dead button and invites a second click.

- **The tooling's first answer was to defer it.** `git log` showed the page untouched since
  milestone 5, so the bug predated the release being prepared, and shipping v1.4.3 would not make
  it worse. That reasoning is sound and answers the wrong question. I said "but it is a big bug",
  and it was: it is the entry point for every account, the fix is thirty lines, and the release
  was not yet tagged.

- **Fix**: a `useFormStatus` client component — disabled, `aria-busy`, and a label that names where
  the reader is going, since the next thing that happens is the page being replaced by github.com.
  Two tests, falsified by stripping the attributes.

- **Lesson**: **"is this a regression?" and "should this ship?" are different questions**, and only
  the first is answered by blame. Whether the release caused a defect decides who is responsible for
  it; whether the release should carry the fix depends on severity, cost, and whether the tag is
  already cut. The tooling had let the cheap question stand in for the expensive one.

## A comment that borrowed a hazard from another stream, 1 September 2026

- **Issue**: local mode writes the joined question as `message-metadata`, and the tooling justified
  that with a comment naming a defect — "a data part written here arrives before the `start` that
  opens the message, and builds a second one". Review checked it against `ai@7.0.77` rather than
  taking it at face value, and the hazard cannot occur in this stream.

- **Cause**: the mechanism is real, in the cloud route, where ADR 044 documents it in detail. Local
  mode's stream has no `start` chunk to arrive ahead of: `createUIMessageStream` never emits one,
  and only the merged `toUIMessageStream` in the route supplies it. The tooling carried the reason
  across with the pattern.

- **The code was right for a different reason.** The cloud rewrite lands in the same metadata field,
  so `message-list` renders both from one branch. That is a coupling worth a comment; the hazard was
  a sentence that would send the next reader hunting for a chunk nothing writes.

- **Lesson**: **a comment naming a defect is a claim about the runtime, and it has to be true of the
  runtime it sits in.** Borrowing a rationale is how a plausible sentence outlives the condition
  that made it plausible — and the more precisely it names a mechanism, the longer the next reader
  spends looking for it.

- **And a phrase that spread faster than its own correction**: the retry was described as costing
  "one embedding" in a code comment, in ADR 044, in the backlog, and in the title of ADR 048 — whose
  own body already corrected it to a second IndexedDB read and cosine scan. Correcting a claim in
  the document that makes it is not the same as correcting it, and a title is the copy most likely
  to be quoted onward.

- **The same review's cheaper catch**: four prompt knobs shipped behind eval flags with no test
  setting any of them. Every one defaults to the shipped value, so the coverage gates stayed green
  on a point of headroom and nothing looked wrong. A branch nothing runs is a branch nothing pins —
  including the blank line separating the placement rule from the worked example, which ADR 050 had
  to retract a conclusion over. It has a test now, and halving that newline turns it red.

## The fourth correction is not a fix, 1 September 2026

- **Issue**: the README's test table said 888 unit tests; the suite had 927. Found while reading
  the milestone state, not by any check — nothing in the repo compares the two.

- **Cause, and the part worth recording**: `git log` shows the same table corrected by hand in
  #161, #248 and #255. Three fixes, each one correct, each one lasting until the next commit that
  added a test. A number nothing verifies drifts at exactly the rate the project is worked on.

- **Two more claims failed the same way.** The README said local mode "sometimes answers citing
  nothing at all", where the measurement is 0 of 24 — always, not sometimes — and said the
  difficulty ahead was that "the reader has no way to see" it, which the `/local` page had already
  fixed by publishing the numbers. The prose was written when both were true and outlived them.

- **Fix**: the counts are checked against the JUnit artifact each suite already writes, in the job
  that produced it. A Vitest test could not do this — asserting the suite's own size from inside
  the suite changes the number it asserts, so the check has to read something written after
  collection.

- **Lesson**: **when a fact has been corrected three times, the fix is not a fourth correction.**
  The repeated edit is the signal that the claim needs a mechanism rather than an author. The
  tooling nearly shipped the fourth one, and it would have been wrong again within a week.

- **And a smaller one, in the tooling's own code**: the first version of the checker built its
  pattern with `new RegExp` from a template string, and one collapsed escape turned it into an
  alternation that matched every line and captured nothing — so it reported the README's count as
  `undefined` against a table that was correct. Splitting the markdown row on `|` needs no escaping
  and cannot fail that way. A check that can report a false failure is worse than the drift it
  guards.

## The same comment defect, one slice after writing it down, 2 September 2026

- **Issue**: the count checker read the JUnit root's `tests` attribute, and the tooling explained
  the choice with _"the root total, not a sum: a file that fails to collect still contributes a
  `<testsuite>`, so summing would read a broken run as a smaller one."_ Review checked Vitest's
  reporter instead of the comment. The root attribute **is** the sum —
  `stats.tests += file.tasks.length` — and a file that fails to load contributes one synthetic
  task rather than its real count, so the total reads low exactly as described. The comment named
  a protection the code does not have.

- **What actually holds**: the test step runs first and fails, so CI never reaches the check. That
  is ordering in the workflow, not a property of the attribute.

- **The part worth recording is that this is the second time in two days.** The previous entry is
  about a comment that borrowed a hazard from the cloud stream into local mode. Same shape: a
  confident sentence about a mechanism, plausible, unverified, and wrong in the direction that
  makes the code look better than it is. Writing the lesson down did not prevent the repeat.

- **Fix**: the comment is deleted. Reading a documented attribute needs no justification, and the
  honest version — "the test step fails first" — is visible in the workflow.

- **Lesson**: **a comment claiming a defense has to be checked like a test would be.** The class
  the tooling keeps hitting is not carelessness about facts in general; it is specifically the
  sentence that explains why a choice is _safe_, which is the one kind of comment it writes
  without opening the source it describes.

- **Also caught, and cheaper**: the count check was placed between the model test run and the
  `Save the model` step, which is gated on `success()`. A stale README would have failed the job
  before the save and discarded the 31 MB the run had just downloaded — and the commit that adds a
  model test is precisely the one that both busts the cache key and moves the count, so it would
  re-fetch on every push until the docs caught up. The check now runs after the save.

## A vendor fact inferred from a dropdown, 6 September 2026

- **Issue**: the backlog entry recording the email-sender decision claimed "Scaleway caps API key
  lifetime at one year — there is no non-expiring option", and built a consequence on it: a dated
  outage, a canary check worth building, and an argument for the credentials ADR that magic link
  carries an ongoing cost OAuth does not. Review checked Scaleway's IAM documentation. Keys **do not
  expire unless an expiry is set**; the ceiling is an Organization-level maximum credential duration,
  a setting on our account.

- **Cause**: the tooling read the console's "API keys in this Organization can be valid for up to
  1 year", which is true, and reported it as a property of the vendor, which it is not. The dropdown
  offered nothing longer because of a setting nobody had looked for.

- **Where it happened is the point.** That sentence sits in the commit whose entire argument is that
  vendor claims must be read from primary sources — the same commit that disqualifies Resend by
  quoting its documentation and clears Scaleway by quoting Article 11 of its DPA. Two facts checked
  properly, one inferred from a UI, in one file.

- **Fix**: the entry states what is true and records the expiry as a decision of ours that is still
  open, with what each option costs. The argument aimed at the credentials ADR is gone, because the
  premise it rested on was the false one.

- **Lesson**: **a console tells you what your account is configured to do, not what the product can
  do.** The two are the same sentence from the inside and different facts, and only the second one
  belongs in a document that argues about vendors. The tell is available in advance: no source
  could have been quoted for the claim, and every other claim in that commit had one.

- **And the shape it shares with the rest of this file**: the check the tooling applied to the
  residency question — read the primary source, quote it — was right there, already running, and
  went unused on the sentence in the next paragraph.

## A test that pinned the half that worked, 7 September 2026

- **Issue**: ADR 053 states that `sign_in_link` is filtered out of the usage counts "without that, a
  guest asking the demo questions shares an `ipHash` with a stranger asking for links, and either
  would exhaust the other's allowance". Only one of those two directions was implemented.
  `countSignInLinksSince` filtered on kind; `countRequestsSince` and `countAllRequestsSince` did not.
  So chat did not spend the link allowance, but links spent the chat allowance — and the app-wide
  ceiling, where five addresses at full throttle would have closed the demo to every guest and seven
  would have refused chat to signed-in users.

- **Cause**: the tooling wrote the filter where it was working. The new query got the new
  predicate; the two existing queries were never opened, because nothing about writing
  `countSignInLinksSince` requires reading them.

- **The integration test made it worse rather than catching it.** The tooling wrote one case —
  "does not spend the allowance on a guest asking the demo questions" — and it passes, because it
  tests the direction that works. A green test named after the property gave the ADR's claim a
  second signature.

- **Fix**: both counters filter, and the classification is a `Record<UsageKind, boolean>` rather than
  a list, so a new kind does not compile until someone says whether it costs a provider call. The new
  test asserts both counters against a caller holding link rows _and_ one chat row, so it fails at 6
  if the filter goes and at 0 if the counter breaks.

- **Lesson**: **a claim with the word "either" in it needs two tests, and the one you will write is
  the one you were already thinking about.** The asymmetry was visible in the ADR sentence itself —
  it names two directions — and the test file names one. Reading the ADR against the test list would
  have found this without reading any code.

## The throw stopped the mail, not the row, 7 September 2026

- **Issue**: the sign-in throttle refuses by throwing from `sendVerificationRequest`. Auth.js's
  `send-token.js` invokes `adapter.createVerificationToken(...)` and the provider's send, then awaits
  both with `Promise.all`. The adapter call has already started, so a refused request still wrote a
  `verification_tokens` row holding the address in the clear. Nothing pruned that table: Auth.js
  deletes a token when the link is _clicked_, and account deletion reaches only rows whose identifier
  is a current user's address. Unclicked links, links for addresses that never became accounts, and
  every refused attempt accumulated with no bound, writable by an unauthenticated caller.

- **Cause**: the tooling reasoned carefully about _where_ the throttle belongs — inside the
  provider, because Auth.js owns `/api/auth/*` and the send is the line that spends money — and
  that reasoning is still right. What it never asked is what the rest of the request does once
  its part throws. It treated the callback as the whole operation because it was the whole of its
  code.

- **Fix**: expired rows are swept, on the sign-in send rather than only on the polled documents `GET`
  the existing sweeps ride, because the callers who fill that table are not signed in and never reach
  that route. The refused row is accepted rather than prevented — refusing earlier means a check
  outside the provider, which is the thing the design rejected — and a 15-minute expiry makes it
  collectable almost immediately. It ended up on both hosts: see the entry below.

- **Lesson**: **throwing out of a library callback aborts your work, not the library's.** The
  question to ask of any hook is what the caller had already set in motion before it called you, and
  the answer is in the caller's source, which took one file to read.

## The page contradicted its own ADR, in the same branch, 7 September 2026

- **Issue**: ADR 052 reads Scaleway's DPA Article 11.2.2 precisely and says the careful thing —
  storage outside the EU is permitted _with prior notice_, so this is a commitment with notice and
  not a guarantee, and "never leaves the EU" is not supportable. It then asserts that nothing on the
  privacy page says it. The privacy page said the data processing agreement "commits to storing
  personal data in the European Union", and both files shipped in the same branch.

- **Cause**: the page's sentence was written first, from the same research, before the ADR forced the
  clause to be read word by word. The ADR improved on it and nobody went back.

- **Fix**: the page carries the ADR's formulation, plus a sentence naming what it is not. A test pins
  both the new wording and the _absence_ of the old, so the stronger claim cannot return quietly.

- **Lesson**: **an ADR that says "nothing on the page claims X" is asserting something about another
  file, and that is a claim to check, not to write.** The sentence was in the ADR precisely because it
  was the risk worth naming — which made it the one line most worth verifying against the page.

- **And the shape it shares with the entry above**: the milestone's opening act was disqualifying a
  vendor for a residency claim stronger than its source. The page then made one.

## A helper's trade-off belongs to the host it was written for, 7 September 2026

- **Issue**: `atMostEvery` claims its window only after the work resolves, and `sweeps.test.ts` pins
  that deliberately — "the gate advancing on failure would skip the sweep until the next window, and
  this endpoint is only polled while a document is processing." The tooling reused the helper to
  host a new sweep on the sign-in send and never re-read that reasoning. On the new host the
  inverse holds: the caller is anonymous, arrival is attacker-paced, and a sweep that kept failing
  would be retried by every request rather than once a window. The sweep also sat above the
  throttle, so nothing had rate-limited it yet.

- **Cause**: the helper's comment reads as a property of the helper. It is a property of the helper
  _plus the endpoint it was written against_, and the sentence naming the endpoint was right there.
  The tooling read it as justification for the existing behavior rather than as a statement of the
  conditions the behavior depends on.

- **Fix**: the sweep moved below the admission check, so the allowance paces it, and the failure is
  swallowed inside the work so the window is claimed either way. Both are one line. The unit test
  that asserted the old ordering was inverted rather than deleted — a refused caller sweeping nothing
  is now the property worth pinning.

- **Lesson**: **a documented trade-off is scoped to the conditions that made it a good trade, and
  reuse is where those change silently.** The tell is mechanical: if a comment justifying a design
  names a specific caller, adding a second caller invalidates the comment until someone checks.

## The falsification that could not have failed, 7 September 2026

- **Issue**: review pointed out that the throttle's error code and the copy the reader sees live in
  two files with nothing binding them — delete the `AccessDenied` entry from the sign-in page's map
  and the whole suite stays green. The tooling wrote the E2E test, then falsified it by deleting
  the map entry and re-running. **It passed.** Which would have meant the new test was worthless.

- **Cause**: Playwright's `webServer` runs `pnpm start`, which serves the prebuilt `.next`. Editing a
  source file changes nothing until `pnpm build` runs again. The falsification ran against bytes that
  still contained the entry it had just deleted.

- **Fix**: rebuild, re-run, and it fails with `"Something went wrong signing you in."` — the fallback,
  which is exactly what review predicted. The test is real. Nothing about the test changed.

- **And a second stale artifact in the same hour**: `CI=1 pnpm test:e2e --reporter=list` writes no
  JUnit file, because `--reporter` replaces the config's reporter list rather than adding to it. So
  `check-test-counts` compared the README against a report from a previous day — a run whose 163
  tests were all `skipped`. Same shape as the entry above it in this file, one day later.

- **Lesson**: **a green falsification is a result about the harness, not about the test.** When
  breaking the code on purpose does not break the test, the first hypothesis is that the break never
  reached the thing under test — and for anything served from a build artifact, it usually has not.

## The stub was shaped like the bug, 8 September 2026

- **Issue**: the fix under test was moving a `.catch` from around a gate to inside the work it
  gates — `pruneExpiredTokens(swallowFailures(work))` rather than
  `pruneExpiredTokens(work).catch(...)`. The difference is only visible in `atMostEvery`, which
  claims its window after the work resolves: swallowed inside, a failing sweep spends its hour;
  swallowed outside, every later request retries it. The tooling's unit test mocked the gate as
  `(work) => work()`. Both placements pass through that stub identically. The test written to pin
  the fix could not have failed on the bug.

- **Cause**: the tooling mocked the gate because its window is module state and would have leaked
  between cases — a real problem with a real fix, which the file next door already used:
  `atMostEvery` with a clock the test owns. It reached for the cheaper stub instead and stopped
  thinking once the leak was solved, because the leak was the problem it had in mind.

- **Fix**: `vi.mock("@/lib/sweeps", importOriginal)` keeping the real `atMostEvery` and the real
  `swallowFailures`, on a hoisted `clock`. Two cases now: a failing sweep is invoked once across two
  requests, and — the positive control — the work does run again once the clock passes the hour.
  Falsified by restoring the old placement: 2 invocations instead of 1.

- **Lesson**: **a stub that erases the distinction your change is about turns a green test into
  decoration.** The check is mechanical and takes a second: name the two implementations the test is
  meant to separate, and ask whether the mock treats them differently. If the mock is a pass-through,
  the answer is almost always no.

## A claim inherited from a review, shipped in an ADR, 8 September 2026

- **Issue**: ADR 053 states the sweep's second host is `POST /api/w/:id/documents`. It is the `GET`.
  All three sweeps on that route are in the polled read handler, which is the entire reason they are
  gated — the comment two lines above them says the client polls every two seconds.

- **Cause**: the previous review described the existing sweep as running "when a signed-in user
  uploads a document". The tooling used that sentence to reason about where the tail was
  uncollected, agreed with the conclusion, added the second host — and never opened the handler it
  was adding it to. The conclusion was right, which is what let the wrong premise through.

- **Fix**: the ADR names the `GET`, and says what that host is actually bounded by — authorization,
  not an allowance — so the sentence about the allowance pacing the sweep is scoped to the sign-in
  path where it is true. The same wrong host in this file's earlier entry is corrected too.

- **Lesson**: **a reviewer's description of your code is a claim about your code, and it inherits
  no authority from being in a review.** The asymmetry is what makes it dangerous: their _findings_
  arrive with evidence attached, and their _descriptions_ of the surrounding code arrive as
  background. The tooling verified all four mechanisms that review reported as defects and none
  of the sentences framing them.

## The measurement measured the wrong process, 10 September 2026

- **Issue**: the maintenance slice turned on a flag, and its whole shape depended on whether
  `NextResponse.rewrite(url, { status: 503 })` preserves the status in Next 16. The tooling built
  it, started a server with `MAINTENANCE=on`, curled, and got 503 — correct. Then it killed the
  server with `pkill -f "port 3100"`, restarted without the flag, curled again, and got **503
  again**. Read naively that says the switch is stuck on and cannot be turned off.

- **Cause**: `pkill -f` matched nothing on Windows, so the first server never died. The second
  `pnpm start` failed to bind the port and exited, silently, into a log nobody was reading. Every
  request in the "flag off" run was answered by the still-running "flag on" process.

- **Fix**: identify the listener by port and kill it by pid, then re-measure. With a genuinely fresh
  server: `/` 200, `/account` 307, `/maintenance` 200. Both directions confirmed.

- **Lesson**: **a second measurement is only a second measurement if something changed between
  them.** The tell was available and was walked past: a result that says "this switch cannot be
  turned off" is describing an implausible product, and implausible results are about the harness far
  more often than the code. The same shape as the falsification that passed against a stale build
  three days earlier — confirm the _setup_ changed before believing the outcome did.

## A merge where a substitution was meant, 10 September 2026

- **Issue**: extracting the status-page shell gave it a `contentClassName` prop, and the tooling
  routed it through `cn("flex flex-wrap gap-3", contentClassName)`. The two error boundaries pass
  `space-y-4`. `cn` merges rather than replaces when the classes touch different properties, so
  both would have rendered `flex flex-wrap gap-3 space-y-4` — and `space-y` on a flex _row_ does
  nothing. Both boundaries would have silently lost the spacing between their alert, their button
  and their digest.

- **Cause**: `cn` is the reflex for a className prop, and it is right when the prop is an addition.
  Here the prop is an alternative, and nothing about the call site says which kind it is.

- **Fix**: `contentClassName ?? "flex flex-wrap gap-3"`, and a test asserting the default class is
  _absent_ when an override is given, not merely that the override is present.

- **Lesson**: **before reaching for `cn`, decide whether the caller is adding or replacing.** The
  failure is invisible in review — the class is right there in the output — and invisible in a test
  that only checks the override arrived. A test that asserts what is _gone_ is the one that catches
  it.

## A comment claiming a property nothing compared, 10 September 2026

- **Issue**: `app/(app)/account/loading.tsx` said it "reserves the real layout, so nothing jumps on
  arrival". It reserved two cards; the signed-in page renders four. The claim had been false for two
  milestones, and the avatar added this release made it worse.

- **Cause**: the skeleton and the page it imitates are two files with no relationship a tool can
  check. Every card added to one was a card the other silently stopped reserving.

- **Fix**: a test rendering both and comparing `[data-slot="card"]` counts. Also revealed the
  skeleton was drawing `border` where the real `Card` draws `ring-1` and `--card-spacing` — hand-copied
  chrome that had drifted from what it copied — so it is built from `Card` now and cannot drift again.

- **Lesson**: **a comment that states a property is a test that has not been written.** "Reserves the
  real layout" is a claim about two files agreeing; the useful question is what would notice if they
  stopped. Where the answer is "nothing", either write the check or weaken the sentence to what is
  actually guaranteed.

## Three instruments, and only the third measured the claim, 10 September 2026

- **The finding**: review read `proxy.ts` and reported that the maintenance branch never passes
  `request: { headers }` to `NextResponse.rewrite`, so `x-nonce` cannot reach the rewritten request
  and the holding page is served under a policy naming a nonce nothing on the page carries. Under
  `strict-dynamic` that blocks every script. The reasoning is sound, the mechanism is real, and the
  finding marked itself **inferred from the diff, not observed**. It is wrong.

- **Instrument one said it was right.** `curl -sI` for the header, `curl -s` for the body, compare
  the nonces: mismatch. Those are **two requests**, and the proxy mints a nonce per request. What it
  measured is that two requests have two nonces.

- **Instrument two settled the finding.** One request, `curl -si`, header and body: they match, with
  the suggested fix and without it. No defect, and the fix changes nothing observable.

- **Instrument three settled the explanation.** "Next re-runs the proxy for the rewritten request" is
  the obvious account of why they match, and it is also an inference. A `console.log` in the proxy,
  counting the delta across exactly one request, says **one** pass — for `/`, and `/maintenance`
  never re-enters it. The served nonce belongs to that single pass. _How_ the page receives it when
  `x-nonce` was never forwarded is **not established**; only that it does, on every arrangement
  measured.

- **What review got right anyway**: no check in the repository could have told either of us. A unit
  test on `proxy()` reads a response object nobody served; `curl -I` shows a header, not whether the
  page can satisfy it. The gap was real even though the bug was not, and a second Playwright
  `webServer` held at `MAINTENANCE=on` now closes it — the 503, the `Retry-After`, the rewrite
  keeping the URL, and the nonce agreeing with the body, all asserted against a served response.

- **A fourth instrument was wrong on the way there.** The first version of that check looked for
  `script[nonce="…"]` in the DOM and found none. Browsers **blank the `nonce` content attribute**
  after parsing, precisely so a CSS selector cannot read it back. The nonce is in the raw body and
  not in the DOM, so the check reads the body.

- **Lesson**: **"inferred, not observed" is a load-bearing label, and the observation has to be of
  one thing.** Every wrong answer here came from comparing across a boundary that was not stable —
  two requests, a log holding a readiness poll, a DOM the browser had deliberately altered. Before
  believing a comparison, ask what varies between the two sides that is not the thing under test.
  And an explanation offered for a measurement is not part of the measurement.

- **↳ Established, 15 September 2026**: a later review read Next's source, and `node_modules`
  confirms it. Next 16.3.4 takes the nonce from the request's `content-security-policy` header, never
  from `x-nonce`, and before rendering it copies every header the proxy set on its _response_ onto
  the request. The response header was the carrier on both branches, which is why forwarding request
  headers changed nothing, and nothing anywhere read `x-nonce`. Both branches now set the policy on
  the request headers too and `x-nonce` is gone, so the page no longer rests on an undocumented copy.
  Unit tests fail if either branch stops, and a served build still carries one nonce in header and
  body on both. The measurement had been right; the explanation was one file nobody had opened.

## A clean sheet from one run, 13 September 2026

- **Issue**: measuring what the model does with the unanswerable questions that clear the relevance
  floor, the first hand run returned **0 of 5** refusals carrying a citation marker. The conclusion
  it invited was "the prompt holds, stop here". Later runs of the same prompt returned 2, 2, 1, 2
  and 1.

- **Cause**: one sample of a behavior that occurs roughly three times in ten. At that rate, five
  refusals all come back clean with probability 0.7⁵ ≈ 0.17 — about one run in six looks like a
  pass. Nothing about that first run was wrong; reading one run as the answer was.

- **Fix**: `pnpm eval:refusals` runs three times by default and the report prints a spread, never a
  single number. The backlog entry records the first run as the reason for the default.

- **The same investigation found a second version of it.** Classifying the cited sentences by shape
  with a regex for "cover" put every reply into one bucket, because the fix for the refusal opener
  had made every reply begin "The documents do not cover…". The discriminator had become universal,
  so the count measured the discriminator rather than the replies.

- **Lesson**: **the clean sheet is the most persuasive wrong answer available, because it ends the
  investigation.** Before trusting a zero, ask how often zero would appear if the thing were
  present. And when a classifier puts everything in one bucket, check what it is keying on before
  believing the bucket.

## The harness gave the model less than production does, 13 September 2026

- **Issue**: `scripts/eval-refusals.mts` measured what the model does with unanswerable questions
  that clear the relevance floor, and its conclusion — every one refused, nothing invented — went
  onto three public surfaces. Review found the harness called the model without the
  `list_documents` tool and the two-step limit the chat route passes. Tool definitions are part of
  what the model is given, and the tool is only reachable past the floor, which is exactly the
  branch being measured.

- **Cause**: the harness rebuilt the model call from the parts it needed — model, system prompt,
  question — and the route's call carried two more that were written inline, where nothing outside
  the route could reuse them. A copy would have drifted the first time either changed.

- **Fix**: the tool and the step limit moved to `lib/chats/tools.ts`, which the route and the
  harness both import. Re-measured with them: 2, 2 and 1 refusals carried a marker across three runs,
  all fifteen replies were refusals, none invented anything, and the tool never fired. The published
  conclusion held — but until this run it held for a configuration that does not ship.

- **Lesson**: **a harness that measures production has to import production, not resemble it.** The
  same shape as the stale-build falsification on 7 September and ADR 035's worked example sent as
  conversation turns: each measured a neighbor of the real thing and reported on the real thing. The
  check is to list every argument the production call passes and ask of each one whether the harness
  gets it from the same place.

## "Deterministic" from one sample, 14 September 2026

- **Issue**: the backlog entry arguing that rule 4 may be the wrong rule said _"The citations are
  deterministic per question"_, and quoted one reply from each of two questions as that question's
  shape. Review tallied the three committed refusal reports and found the shapes moving within a
  single configuration: under the shipped prompt and tool, the bed-size question carried markers in
  two runs of three, and in the report before it, one.

- **Cause**: nothing in the harness or the chat route sets a temperature, so nothing made a reply
  repeat. The sentence described the runs in hand rather than the configuration, and no second run
  of the same configuration was compared before the word was written.

- **Fix**: a ↳ on the entry with the per-question counts from all three reports. The conclusion the
  sentence supported still stands — the question asked matters most, with the warranty question
  cited in 8 of 9 runs and the support-team question in none — so a sentence changes and the
  decision does not.

- **Lesson**: **"deterministic" is a claim about the configuration, and a sample cannot make it.**
  The clean sheet of 13 September, moved from a count to a shape. Before calling an output fixed,
  name what fixes it — a temperature, a seed, a cache — or run it again and compare.

## A session that slides in the database and not in the browser, 14 September 2026

- **Issue**: the sign-in page and the privacy page both said the session cookie keeps a reader
  signed in "until you go 30 days without a visit", and the comment on `SESSION_MAX_AGE_SECONDS`
  said the lifetime counts from the last visit. Review found the cookie expires 30 days after sign-in
  however often the reader comes back — on the page that calls itself "a promise, not a disclaimer".

- **Cause**: the claim was read off `@auth/core`'s session action, which does slide the row: a
  request that reads a session more than a day after its last extension rewrites `expires` and
  returns a refreshed cookie. next-auth's `auth()`, called with no arguments as a server component
  calls it, parses the session from that response and discards the response, headers included.
  That is the only way this app reads a session — `getActor()` calls it, `proxy.ts` does not, no
  route is wrapped in `auth(handler)`, and nothing polls `/api/auth/session` — so the row moves and
  the browser's copy keeps its sign-in date.

- **Fix**: both pages now say 30 days from signing in, however often you visit, and so do the
  constant's comment and ADR 054. An E2E test signs in, ages the session row past the update
  interval, visits a page, and checks that the row moved and the cookie did not, so either half
  changing fails it. Making the session actually slide needs the refreshed cookie on a response the
  browser receives — today that means an `auth()` call in the proxy — and was kept out of a patch.

- **Lesson**: **a dependency's behavior belongs to the call path, not to the dependency.** The
  source that was read was the function doing the work, not the one this app calls. The same shape
  as the harness that measured a neighbor of production: before quoting what a library does, trace
  it from our own call site to the byte the reader receives.

## A zero-risk region drawn from ten points, 14 September 2026

- **Issue**: the design for a banded relevance floor accepted any question whose closest passage sat
  below 0.332 without a second look, and called that region zero-risk, because none of the golden
  set's ten unanswerable questions landed there. Review asked for two things before anything was
  built: that the band be reported as in-sample, and that new unanswerable questions be named for
  what they sample rather than blended into the golden set.

- **Cause**: 0.332 was the lowest of ten measured distances. The minimum of ten is the least stable
  number a sample offers, and "no unanswerable question below it" described the ten questions rather
  than the corpus.

- **Fix**: fifteen adversarial questions, each naming something a document is about and asking for a
  detail it does not cover, written before any distance was measured and kept in their own
  `UNCOVERED_SET`, reported beside the golden set rather than inside it. All fifteen clear the shipped
  floor, nine sit below 0.332, and the nearest, at 0.220, is closer than any answerable question. The
  band as designed would have waved most of them through, and it was not built.

- **Lesson**: **a boundary read off a sample's extreme is a claim about the sample.** The clean sheet
  again, in another unit: zero observations below a line drawn at the lowest observation is true by
  construction. Before a design rests on an empty region, add points aimed at it.

## A closed issue cited as a live hazard, 14 September 2026

- **Issue**: setting up mutation testing, the choice of Vitest's node environment for Stryker's
  config rested on stryker-js#4336, _"Using stryker & vitest runner & JSDOM in UI test cannot PASS
  dry run"_. Review opened the issue: it was closed, fixed by a pull request in the runner. The
  reason had been carried in from a source rather than checked.

- **Cause**: an issue title that matched the setup, read as its current state. Nothing in the
  citation said when it was true, so "was reported" became "is" on its way into the design.

- **Fix**: the decision stayed and the reason changed to one that can be checked here. `lib/rag` and
  `lib/ai` touch no DOM — their tests were searched for DOM use, and all 255 pass under the node
  environment — and Stryker runs tests once per mutant, so jsdom's setup would be paid hundreds of
  times. The issue that is open, #6210, where Vitest 5 breaks the runner's per-test selection, is
  guarded twice: a Dependabot ignore on Vitest majors, and a check that fails a run with no killed
  mutants.

- **Lesson**: **an issue number is a claim about a moment.** A link makes a reason look checked
  whether or not anyone opened it. Read the issue's state before its number goes into a design.

## Nine tests that passed whether or not the code worked, 15 September 2026

- **Issue**: the first mutation run over `lib/rag` and `lib/ai` left 162 changes to the code
  undetected, and sorting them found nine tests that could not fail on the behavior they are named
  for. The OCR test fed bytes the PDF parser cannot open, so the corrupt-file branch answered, and
  its regex accepted that message too; the empty-text branch it names had never run under test. The
  rank-1 fusion score used `toBeCloseTo`, whose default two decimal places cannot tell 1/61 from 1/59.
  Chunking's whitespace tests used fixtures in which neither a whitespace-only segment nor a leading
  space could form. The recall test had one chunk and one passage, so "any" and "every" agreed. And
  `cutSignal`'s test, written this milestone, listed its cases already in sorted order.

- **Cause**: each checks the right property against an input that never reaches the path. Each was
  written beside the code it tests, and a fixture shaped like the case the code was written for cannot
  catch the code leaving it. Coverage reported every one of those lines as run, because other inputs
  ran them.

- **Fix**: each fixture was changed until the mutants it missed fail it — a real one-page PDF with no
  text, an exact `toBe`, a paragraph of spaces before one too long to merge, a second chunk that covers
  nothing, answerable readings out of order — and the behaviors with no test at all got one. Writing
  them also corrected the sort three times, which ADR 056 records: a mutant sorted under a test that
  could not fail changes nothing, one sorted as changing nothing emitted a duplicate chunk, and one
  had never had a test that could catch it.

- **Lesson**: **a test's name is a claim about its input, and nothing checks the claim.** Earlier
  entries in this file found tests like these by hand, one at a time, by breaking the code on purpose.
  Mutation testing is that habit run over every line, and its first pass found nine at once.

## A report whose rows could not say which row they were, 15 September 2026

- **Issue**: review found two rows of `eval/report.md`'s second-opinion table identical, byte for
  byte. `cutSignal` returns one row per budget of answerable refusals — 0, 1 and 2 — and the script
  printed all three under the signal's name with no column saying which budget each was.

- **Cause**: a row carried what its cut spent, not what it was allowed. Those differ exactly when
  answerable readings tie: the threshold is the (allowed + 1)-th lowest reading, and a tie keeps it
  from moving, which is the documented behavior. So correct output read as a rendering bug, in the
  one file written to be compared across runs. ADR 055's hand-written table shows only the
  zero-budget row, which is why the ambiguity lived in the generated file alone.

- **Fix**: `SignalCut` carries `allowed`, the table has a column for it, and a test gives two tied
  answerable questions a budget of one and checks that the row says one allowed and none spent. The
  committed report was edited to the new layout rather than regenerated: its rows come out in budget
  order, and regenerating would call the provider again for numbers that cannot have changed.

- **Lesson**: **a row has to carry its own key.** Output that is right but cannot be told apart from
  a bug costs a reader the same time as the bug.

## A guard that took its confirmation from the file it guards against, again, 15 September 2026

- **Issue**: review found `eval-refusals.mts` loading `.env.local` before reading `CHAT_PROVIDER` and
  `EVAL_HOST`, so one file could supply a remote `DATABASE_URL`, the host name that confirms it and
  the provider that spends quota, with nothing exported. Its sibling `eval-retrieval.mts` reads both
  before the load, with a comment saying why. Review also found both eval scripts accepting
  `EVAL_HOST=` set but empty: the check was `!== undefined`, and every hostname includes `""`.
  Reading the other guards for the same shape found one more that review did not: `usage-report.mts`
  read `USAGE_HOST` after the load too.

- **Cause**: four scripts — the seed, both evals and the usage report — each carried its own copy of
  one guard, and each copy was written from the shape of the last rather than from its reason. The
  backlog states the principle, that the file which supplied the wrong answer cannot also be the one
  that confirms it, and `eval-retrieval.mts` carried a comment saying the guard should be one helper.
  A principle written in prose protects nothing that a new copy does not repeat.

- **Fix**: `namesHost` in `lib/env/named-host.ts`, used by all four, rejects an empty or blank name,
  with tests for both. The two scripts that read their host after the load now read it before. One
  suggestion was not taken: moving the refusal harness's `EMBEDDINGS_PROVIDER` check above the load
  as well. That check asks which embedder the run will use, and a value `.env.local` supplies is the
  one it would use, so it stays after the load.

- **Lesson**: **a copied guard drifts from its reason.** The earlier copies held; the one written
  after the principle was written down did not. The helper cannot stop a script reading its name
  after the load — that stays a comment's job — but the empty-string case now has one place to live
  and a test.

## A page with no links, inside a layout with six, 15 September 2026

- **Issue**: review found the maintenance holding page serving six links out of itself. The page's
  doc comment and the backlog both said it had none, on purpose: every route answers the holding
  page, so any link lands the reader back on it. The page does leave out its own button, but it
  renders under the root layout, which appends `SiteFooter` to every route — About, Contact, Local
  mode, Privacy Policy, Cookies and Terms, each a 503 back to the page they started on.

- **Cause**: the property was stated about a file, and it belonged to the composition. Nothing in
  `page.tsx` could make it true. The maintenance spec, thorough about the status, `Retry-After`, the
  rewrite, the policy and the assets, asserted nothing about links, so nothing ever checked the
  sentence.

- **Fix**: the proxy and the footer read the switch from one function, `maintenanceOn` in
  `lib/maintenance.ts`, and the footer drops its links while it is on. A unit test renders the footer
  both ways, and the maintenance spec counts the links on the served holding page; run against a
  build without the fix, it fails on the footer's links.

- **Lesson**: **a layout is part of every page it wraps.** A claim about what a page shows has to be
  checked on the page as served, because the page's own file is only one of the things rendering it.

## A total that stops adding up on the first run with an error, 15 September 2026

- **Issue**: review found `check-mutation-report.mts` printing every mutant in the report as its total,
  with only four statuses beneath it. Stryker also reports `Ignored`, `CompileError` and
  `RuntimeError`. The score already left those out, as Stryker's own formula does, but the line above
  it would print a total larger than its parts on the first run to produce one — in the run summary,
  the one place the line is read without the report beside it.

- **Cause**: the breakdown was written from the statuses one run happened to contain. 659 + 150 + 12 +
  9 is 830, so it looked complete.

- **Fix**: the remainder is printed as a fifth term, "ignored or errored", and the score is computed
  from the same detected and undetected counts, so the line and the score come from one set of
  numbers. Checked against a copy of the report with one mutant marked as a compile error.

- **Lesson**: **a breakdown checked against one example is a breakdown of that example.** A sum that
  happens to match is not a sum that has to.

## A null that means "weakest" for two signals and not for the third, 15 September 2026

- **Issue**: review found `margin(k)` returning null when a question retrieved fewer than k passages,
  and `cutSignal` reading every null as the weakest possible reading. For lexical rank and closeness
  that is what null means: no term matched, nothing retrieved. For margin it is the opposite. A
  question whose floor-filtered retrieval holds three close passages is plausibly a precise one, and
  the cut would refuse it before any question that retrieved k.

- **Cause**: the convention was set once, on `Signal`, and the third signal inherited it without its
  meaning being checked. It never fires today: the eval disables the floor, so every case holds the
  full ranking and `margin` always finds its k-th passage.

- **Fix**: a clause on `margin` saying where the null is safe and where it is not, rather than a
  change to an eval-only function no caller can reach the case through. Review also flagged
  `cutSignal`'s fallback, `answerable[allowed] ?? POSITIVE_INFINITY`, as refusing everything when the
  budget passes the last answerable reading. That is correct — refusing everything still refuses no
  more than the budget — and now says so beside the code.

- **Lesson**: **a shared convention has to be read against each thing that inherits it.** A type's
  doc comment states what null means once; every implementation still has to mean it.

## A cooldown reported missing, running on every install, 15 September 2026

- **Issue**: review of Dependabot #384 reported that the repository had no release-age cooldown.
  `minimumReleaseAge` is set nowhere, `pnpm config get` returned undefined, and pnpm's source
  computes a publish cutoff only when the option is truthy, so the `jsdom@30.0.0` exclusion was an
  exemption from nothing. It proposed `minimumReleaseAge: 4320` as costless.
  Each step checked out and the conclusion was wrong. pnpm 11.17.0 defaults the option to 1440
  minutes. `pnpm config get` reports configured values, not built-in defaults. And the source that
  was read belonged to pnpm 10.33.0, the reviewer's global install, which answers `pnpm` outside the
  repository while `packageManager` runs 11.17.0 inside it.

- **Cause**: an unset configured value was read as no value at all, and the code quoted was where
  the option is consumed, not where its default is set. With two pnpm versions on one machine, the
  instrument ran the one the repository does not use.

- **How it was settled**: pnpm 11.17.0's defaults table sets `"minimum-release-age": 24 * 60`. A
  direct test agreed: explicitly adding a TypeScript nightly published five hours earlier did not
  fail, and pnpm wrote the new versions into `minimumReleaseAgeExclude` itself, which is how
  `jsdom@30.0.0` arrived at the scaffold. The same source showed the proposed fix was not free:
  setting `minimumReleaseAge` explicitly turns on `minimumReleaseAgeStrict` as well, and a
  non-interactive install then fails on a young version instead of recording it. The reviewer's own
  record of the applied policy, `minimumReleaseAge: 1440` in pnpm's verification cache, confirmed
  it, and the finding was withdrawn.

- **Fix**: the stale `jsdom@30.0.0` entry is gone, and the list carries the comment it never had:
  pnpm writes it under a default, and setting the option changes more than the window. A test fails
  when the list names a version the lockfile no longer installs.

- **Lesson**: **a setting you cannot see is not a setting that is off.** Ask the tool what it
  applied rather than what it was told, and check which copy of the tool answered.

## A guard against zero kills, on a failure that still kills, 15 September 2026

- **Issue**: `check-mutation-report.mts` is the second guard against stryker-js#6210, and it failed a
  run in which no mutant was killed. Checking the release notes' claim that it catches the Vitest 5
  failure found that it could not. On Vitest 5 the per-test filter matches nothing, but only covered
  mutants run through it: Stryker plans a static mutant with no filter and reruns every test for it,
  and the last report has 56 static mutants killed. A broken run would still count those, pass the
  check, and publish the collapsed score. The issue's reporter saw 47.36 fall to 2.96, not to zero.

- **Cause**: the guard was written from the failure's description, "every covered mutant survives",
  and then counted every mutant. The two sets differ by exactly the mutants the bug cannot reach.

- **Fix**: the check counts kills among mutants that are not static. Run against a copy of the report
  with every covered kill turned into a survivor, the old check passed and the new one fails. Vitest 5
  itself was not run; the planner's source, which gives a static mutant no test filter, is the
  evidence that those mutants stay killed.

- **Lesson**: **test a tripwire against the failure, not its description.** "Zero killed" was a
  reasonable reading of "every mutant survives", and the report said otherwise the whole time.

## A weekly measurement of a branch that moves once a release, 15 September 2026

- **Issue**: review of the 1.8.0 release found `mutation.yml` scheduled weekly. A schedule runs on the
  default branch, and `main` here takes nothing but release merges, so between releases every Monday
  would have re-measured identical code, and only the first run after a release could move the score.
  The README said the number was "re-measured every week on `main`", which would have been true and
  would have told a reader nothing.

- **Cause**: the schedule was chosen for what it measures, released code, without asking how often
  that code changes. In this branching model the default branch and the last release are the same
  commit for weeks at a time.

- **Fix**: the workflow runs on every push to `main`, which here is every release, and on demand.
  That also retires the 60-day switch-off, which applies only to schedules. It was caught before the
  workflow ever ran: GitHub reads a scheduled or manual workflow from the default branch only, so the
  version in this release is the first to exist, and whatever shipped would have stayed until the
  next one.

- **Lesson**: **a schedule tells you only as much as the thing it samples changes.** A weekly
  measurement of a branch that moves once a release is one measurement, repeated.

## A case-sensitive search for a case-insensitive test, 16 September 2026

- **Issue**: moving the landing page's calls to action — the demo first, sign-in second — was staged
  with every reference to the old labels updated, and CI went red on a third one nobody had touched.
  `e2e/auth.spec.ts:452` tabs to the sign-in call to action and presses Enter, and it found it with
  `getByRole("link", { name: /get started/i })`. The label was gone, so the loop tabbed ten times,
  found nothing focused, and the assertion timed out after 30 seconds, three times.

- **Cause**: the sweep for the old labels was `git grep "Get started"`, which is case-sensitive. The
  locator spells it `/get started/i` — lowercase, because the regex carries the `i` flag. Two other
  specs matched the same search and were updated; this one was invisible to it.

- **Fix**: the locator names the new label, `/sign in to upload your own/i`, which also cannot collide
  with the header's own "Sign in". The tab bound goes from 10 to 15: sign-in is now the hero's second
  button rather than its first, so it sits one stop further down a path that was already eight long,
  and the bound is a stop against an endless loop rather than an assertion about the count. A comment
  says which link is meant.

- **Lesson**: **grep the identifier, not the prose.** A user-visible string is written in whatever
  case the assertion needs, so a search for it has to be case-insensitive — or run against the thing
  that does not vary, here the `href`.

## An advisory that named two different fixed versions, 16 September 2026

- **Issue**: Dependabot reported a moderate DoS in qs (`stringify` with `arrayFormat: "comma"` and
  `encodeValuesOnly: true` throws on a null array entry) and said it could not fix it: "the latest
  possible version that can be installed is 6.15.1". The same alert named the fix twice and
  differently — "the earliest fixed version is 6.16.0" in its text, "Patched version 6.15.2" in its
  table.

- **Cause of the dead end**: `typed-rest-client`, which Stryker uses, depends on qs at an **exact**
  pin rather than a range, so no bump of anything above it can move qs. That is what Dependabot
  meant, and it is the same shape as the `sharp` and `postcss` pins already overridden here.

- **What was checked rather than believed**: the published tarballs. 6.15.1 maps the array through
  the raw encoder; 6.15.2 and 6.16.0 both guard null first. So 6.15.2 is the fixed version, and the
  alert's "6.16.0" line is wrong. Reachability was read too: `typed-rest-client` defaults
  `arrayFormat` to `"repeat"`, and Stryker's two call sites — `stryker init` and the dashboard
  reporter — pass no format at all, while this repository runs neither. The path was already
  unreachable.

- **Fix**: an override at `^6.15.2`. Express already brought 6.16.0, so the tree collapses from two
  copies to one, and the advisory's own proof of concept returns `a=,b` where it used to throw.
  `pnpm-workspace.test.ts` fails if any qs in the lockfile falls back inside the affected range.

- **Lesson**: **an advisory is a claim about a version, and versions are readable.** Two numbers in
  one alert cannot both be the earliest fix; the registry settles it in the time it takes to argue.

## A flex child that grew along an axis that had moved, 16 September 2026

- **Issue**: moving the composer's send button to its own row collapsed the field to a single row.
  Two E2E tests caught it — "opens at one row and grows with the question" measured 28px where it
  expected more than 56 — and both had passed for months before this change.

- **Cause**: the textarea carries `flex-1`, which is `flex: 1 1 0%` — grow, shrink, and **a basis of
  zero along the main axis**. Inline the main axis is horizontal, so that basis governs width and the
  inline height `fit()` measured is what the browser uses. Stacking sets `flex-col`, the main axis
  becomes vertical, and the same class now governs height: the basis of zero wins over the inline
  height and the field renders one row tall whatever it contains.

- **Fix**: the field flexes only while it is beside the button — `flex-1` inline, `w-full` stacked.
  Measured both ways against the stylesheet the build produced: 68px of inline height survives inline
  and stacked with `w-full`, and collapses to 28px stacked with `flex-1`, which is the number CI
  reported.

- **Why the local check missed it**: the harness written to verify the stacked geometry gave its
  textarea `rows="3"` rather than the inline height the component sets, so the field had an intrinsic
  height to fall back on and the collapse never appeared. **A harness that substitutes for the thing
  it stands in for is measuring something else** — the same shape as the stale-build and
  two-request mistakes already in this file.

- **Lesson**: **a utility class is relative to an axis, and changing `flex-direction` moves the axis
  under every child.** `flex-1`, `items-*`, `self-*` and `w-full` all mean something different after
  that switch, so a layout that flips direction has to be measured in both states, not reasoned about
  from one.

## A row that went down and would not come back up, 16 September 2026

- **Issue**: with the send button moved to its own row, Shift+Enter dropped it correctly and deleting
  that newline left it there. Only emptying the field restored the single row, which reads as stuck
  rather than deliberate. Found by using it, not by a test — the tests asserted the behavior as
  designed.

- **Cause**: the transition was one way on purpose, and the reason was real: stacking frees the
  button's width, so text that wraps beside it can fit on one row underneath, and measuring the
  stacked width would unstack, re-wrap in the narrower row and stack again. The rule was written to
  avoid that flicker and it also blocked the case that cannot flicker — a hard newline is two rows at
  any width.

- **Fix**: measure at one reference width instead of forbidding the way back. The question is always
  read at the width it has _beside_ the button, so the decision cannot depend on the layout it
  produced, and the row follows the question in both directions. A layout effect re-fits the height
  after the row changes, since the width it was measured at has just moved.

- **Measured first**: at 626px stacked and 586px inline, a hard newline reads 2.00 rows at both, and
  eighteen words of "word" read 1.00 stacked against 2.00 inline — the case that would oscillate, and
  the one the E2E test now types into. The unit tests cannot see it, since jsdom lays nothing out,
  and the flicker needs a keystroke _after_ stacking to appear: nothing re-measures until then.

- **Lesson**: **a one-way rule is a way of not measuring.** It was cheaper than finding the reference
  width, and it bought the flicker's absence with a control that ignores the reader half the time.

## A row that followed the keystrokes and not the window, 16 September 2026

- **Issue**: release review found the composer's control row stranded by a resize. `stacked` was
  computed only in `onChange`, so narrowing a window left a one-row question with the button still
  in its own row 40px below, until the reader typed. Rotating a phone reaches it, as does browser
  zoom.

- **Cause**: the decision was tied to the event that usually changes the width rather than to the
  width. `fit()` had the same gap and had had it since the field first grew — the height went stale
  on resize too — but a stale height is 20px and a stale row is a control that looks stuck, which is
  the complaint the previous fix was written for.

- **Fix**: a `ResizeObserver` on the row re-fits and re-decides, and it watches the width alone,
  since `fit` changes the height and observing that would answer itself. It cannot loop, because the
  question is measured at the width it has beside the button either way, so the second pass reaches
  the same answer as the first.

- **Checked by removing it**: the new E2E test fills a question that fits one row at 1280px, narrows
  the viewport to 700px without typing, and expects the row to drop. Without the observer it fails.

- **Lesson**: **bind a measurement to the thing it measures, not to the event that usually changes
  it.** Two of this component's three measurement bugs were the same mistake: a width read at the
  wrong moment, and a width read in the wrong layout.

## A cost a sighted reader gained and a screen-reader user lost, 16 September 2026

- **Issue**: release review found the landing page's primary link now reads "Try the demo" with
  "No account. No card. Nothing to install." in a sibling paragraph. Nothing tied the two together,
  so a reader moving by links heard the label alone — a fact they had in 1.8.0, when the label
  itself said "no signup".

- **Cause**: moving the sentence out of the label was right for both readers, and only half of it
  was carried across. The label is what a link list reads; a paragraph beside it is not part of the
  link unless it is named as its description.

- **Why nothing caught it**: it is not a violation, so the axe sweep stays green, and it stayed
  green here. The unit test asserted the sentence was _rendered_, which it was.

- **Fix**: `aria-describedby` on the link, pointing at the paragraph, with a unit test on the
  accessible description rather than on the text being present. Checked on a served build:
  the link is described by `cta-note`, "No account. No card. Nothing to install."

- **Lesson**: **moving text out of a control moves it out of the control's name.** A rule against
  sentences in button labels is a rule about what is _shown_; what is _announced_ has to be put back
  deliberately.

## Three guards that would have passed on nothing, 17 September 2026

- **Issue**: release review read the palette guard added a day earlier and found two holes and a
  third beside it. `themeColors()` slices the stylesheet from `@theme inline`, so renaming or
  reformatting that line makes `indexOf` return −1, the block come out empty, and the test pass
  having checked no tokens. The read itself was `source.includes("-" + name)`, which six of the
  nineteen names satisfy through a longer sibling: `bg-primary-foreground` answers for `--primary`.
  And the README's "95 entries of issue found → fix → lesson" was 36 short, last true in June.

- **Cause**: the guard was written to catch a dead token and checked only the half that had gone
  wrong. Its sibling suites in this repository all open with "finds what it checks, rather than
  passing on a pattern that no longer matches"; the new one guarded the source scan that way and
  not the stylesheet scan. The substring was the quickest thing that worked on the case at hand.

- **Fix**: the empty-scan check now covers both sides, the name has to end where the utility does,
  and the README's count is computed from the notes file by a test rather than typed. Each was
  checked by breaking it: `@theme` alone, a `--color-primar` nothing reads, and a README that says 95.

- **Lesson**: **a guard is code, and the first question about new code is what makes it fail.** Two
  of these three would have gone green forever, and the number they were written to protect had
  already drifted for three months with nothing watching it.

## Guards that counted their own reflection, 18 September 2026

- **Issue**: a second release review read the guards added the day before. The palette scan covered
  `app`, `components` and `lib` including their tests, so a class name quoted in a test counted as
  the app reading that token — `--accent` was held up partly by the docstring next to it explaining
  why its sibling is exempt. The same corpus made "it cannot pass on an empty scan" self-satisfying:
  the literal it looked for was in the test file doing the looking. And the name match had a
  boundary on one side only, so `-foreground` matched inside `text-muted-foreground`.

- **Cause**: the scan was written to answer "does this string appear anywhere under the app", which
  is a cheaper question than the one ADR 023 states — whether the app reads the token. Tests are the
  part of the tree most likely to name a class they do not use.

- **Fix**: tests are out of the corpus, and a declared name that ends in the one being checked is cut
  out before matching, so `muted-foreground` cannot answer for `foreground`. The reviewer's
  suggestion, a lookbehind, was tried first and rejected by measurement: every utility has a prefix,
  so requiring a non-word character before the hyphen reported sixteen live tokens as unread.
  Deleting the real `bg-accent` from the citation chip now fails the guard, where before the
  docstring kept it green.

- **Also**: the README's entry count is counted from headings rather than from `**Lesson**` lines,
  which were an exact proxy only by luck, and the note beside it said "36 short" of a number that had
  moved three entries by the time it merged.

- **Lesson**: **a test that scans the repository will scan itself.** Anything asserting on a string
  the codebase contains has to say which part of the codebase counts, or the assertion's own text
  becomes evidence for it.

## A subscription that renewed itself every keystroke, 18 September 2026

- **Issue**: review found the composer's `ResizeObserver` effect with no dependency array, and the
  omission load-bearing: the callback reads `stacked` to know which width it is measuring from, so
  `[]` — the obvious tidy-up — would have left it measuring at the inline width forever, silently.
  `react-hooks/exhaustive-deps` says nothing about a missing array, only about an incomplete one.

- **What the first fix got wrong**: adding `[stacked]` made the rule complain about
  `rowsBesideTheButton`, and adding _that_ would have restored the per-render subscription the array
  was added to stop, because the function is rebuilt on every render.

- **Fix**: neither function needed the component's scope. `fit` and `rowsBesideTheButton` take the
  element — and now the button and the current row — as arguments, and live at module scope, where
  their identity is stable. The effect's dependency is then the one thing it actually depends on,
  `stacked`, and the linter agrees without being told to be quiet.

- **Also checked**: the file's first `useLayoutEffect` warns about nothing under React 19. A dev
  build was loaded, a question typed until the row stacked, and the console carried the DevTools
  notice and an HMR line, nothing else.

- **Lesson**: **a hook's dependency list is a claim about what its callback closes over, so the fix
  for an awkward list is usually to close over less.** Moving the two helpers out made the right
  array obvious and the linter's complaint disappear at the same time.

## A clipboard assertion that only held on one operating system, 19 September 2026

- **Issue**: the end-to-end test for copying an answer read the clipboard back and matched
  `/\nSources:\n/`. It failed here while the feature worked: the text was exactly right, and the
  break between the prose and the source list was `\r\n`.

- **Cause**: a browser writes the clipboard in the platform's line endings. Chromium on Windows
  gives CRLF, the Linux runner gives LF, and the assertion was written against whichever machine it
  was first run on. It would have passed in CI and failed for anyone developing on Windows, which is
  the worse way round — the failure looks like a defect in the feature.

- **Fix**: `/\r?\nSources:\r?\n/`, with a line saying why. The formatter itself is unchanged and its
  unit tests still assert exact `\n`, because that is what the code produces; only the round trip
  through the clipboard is platform-dependent.

- **Lesson**: **anything that leaves the process comes back in the platform's dialect.** A string the
  code owns can be asserted exactly; a string the operating system handed back has to be matched on
  what it means.

## A screenshot that became the largest paint, 20 September 2026

> **Superseded in part on 30 September 2026** — see "A cost published from two runs" below. The two
> points this entry attributes to the screenshot do not survive a controlled re-measure: fifteen runs
> on one harness read 94 with the figure and 94–95 without, LCP 3.0s either way. The heading still
> holds — the figure does become the largest paint — but it does not make it later.

- **Issue**: the landing page's new "how it works" section put a product screenshot on the page, and
  Lighthouse fell from 96 to 94 locally with largest-contentful-paint going 2.7s to 3.1s. Cumulative
  layout shift stayed at 0, which the explicit dimensions bought.

- **What the measurement said, rather than what seemed likely**: the LCP element is the screenshot
  itself. On a 412px-wide phone viewport its top sits at 676px, inside an 823px fold, so it is a
  paint candidate wherever the section goes — moving it below the feature cards changed nothing,
  and neither did `priority`, because the cost is render rather than fetch (1.3s render delay
  against 88ms of transfer).

- **What was tried and rejected**: the section above the cards and below them, `priority` on both
  images, and a narrower rendered width. All measured, all 94. The two points are what a 1.2-megapixel
  raster costs to decode and paint under a 4× CPU throttle, and no arrangement of it avoids that.

- **Shipped with the number recorded rather than tuned away.** The README's table is filled from
  deployed runs, where the last landing measurement was 98 on Vercel's CDN; this one is a local
  `next start` with the image optimizer warming on demand, so it is a lower bound rather than the
  figure that goes in the table. The deployed page is re-measured after this ships, and if it lands
  under 95 the fix has a real number behind it instead of a guess.

- **Lesson**: **an image is not a below-the-fold image on a phone.** A fold is 823px tall and a hero
  is not, so "put it lower" is a desktop intuition — the only things that move an LCP of this kind
  are fewer pixels or no picture.

## A type that only existed after a build, 20 September 2026

- **Issue**: importing a screenshot for `next/image` passed lint and typecheck here and failed both
  in CI — "Unsafe assignment of an error typed value" on the two imports. Nothing about the code
  differed.

- **Cause**: `next-env.d.ts` declares `*.png`, and it is **generated by `next build` and gitignored**.
  This machine had one from an earlier build; a clean checkout does not, and CI runs lint and
  typecheck before it builds. The import was therefore untyped exactly where it mattered and typed
  everywhere it did not.

- **Fix**: `types/images.d.ts` declares the module against `StaticImageData`, so the type does not
  depend on a build having run. Reproduced properly before and after: with `next-env.d.ts` and
  `.next/` moved aside, lint reports the same two errors and typecheck adds "Cannot find module", and
  with the declaration both pass.

- **Then the fix failed the same way, for a different reason.** The declaration used an inline
  `import()` type annotation, which this repository's lint forbids — unnoticed because what was
  linted afterwards was the component, not the file being added. It is a top-level `import type`
  inside the module block now, and what settled it was `eslint .` in a worktree checked out fresh
  from the pushed commit, with no generated types in it.

- **Lesson**: **a generated file is not part of the repository, however reliably it sits on your
  disk** — and a fix for a clean-checkout failure has to be tested on a clean checkout. Linting the
  file you changed is not the same as running the command CI runs.

## A true number that was still the wrong one to quote, 21 September 2026

- **Issue**: the proof strip led with **1.00 retrieval recall at eight passages**. The figure is
  real and `eval/report.md` carries it, so the provenance test passed — but it is the most
  flattering cell in that table. Precision at k=8 is 0.14 over three documents, and the README's
  own prose leads with the top-three number instead, because that is the one that says something.

- **Fix**: quote **0.95, the answering passage in the top three**. The comment beside the constant
  now records why the higher number was rejected, so nobody restores it as an improvement.

- **The test was weaker than it looked, too.** It asserts each figure appears somewhere in the
  README or the report. `1.00` appears 38 times across them — mostly as cells in distance tables —
  so the assertion would have held for a recall that had changed. `0.95` appears three times.
  A membership check is only as strong as the rarity of the string it looks for.

- **Lesson**: **a number being true is not the same as it being the one to publish.** Picking the
  best cell out of a measured table is selection, and a page whose whole claim is "measured rather
  than asserted" is the worst place to do it.

## A guard the trusted test could not reach, 21 September 2026

- **Issue**: the closing call to action at the foot of the landing page links to `/demo`, a GET that
  sets a guest cookie. It was written with `prefetch={prefetchFor(href)}`, and the tooling claimed
  `e2e/auth.spec.ts`'s "reading the landing page starts no session" already covered it. Removing the
  prop to prove that — the test still passed.

- **Cause**: Next prefetches a `<Link>` when it **enters the viewport**, not when the page loads.
  The hero's links are above the fold, which is why the original bug was caught there. A link at the
  foot of a long page is never reached by a test that only calls `goto` and waits for the network to
  settle, so its guard was unverifiable.

- **Fix**: the test scrolls the closing link into view before it reads the cookies. With the guard
  removed it then fails on `Received array: ["citeseek.guest"]`, which is the behavior a real reader
  would have got: a session handed to anyone who scrolled to the bottom, without clicking anything.

- **Lesson**: **"an existing test covers this" is a claim, and the way to check it is to break the
  code and watch it go red.** The test was real, the bug class was the one it was written for, and
  it still could not see the new case — because the trigger was viewport entry and the test never
  scrolled. Coverage of a behavior is not coverage of every element that has it.

## A comment that was true for one day, 21 September 2026

- **Issue**: the `adm-zip` override carried a written reason — `pnpm audit` names `>=0.6.1` as the
  fix, but that is "npm's feed naming a release that was never published", GitHub says patched
  versions None, and 0.6.0 is the latest on the registry. It justified an `audit.ignore` entry and a
  by-hand alert dismissal. It was accurate when written on 10 September. adm-zip 0.6.1 was published
  on **11 September**, and nothing looked again for ten days.

- **Cause**: a claim about the state of the world outside the repository, written in the present
  tense with no expiry. The two advisory sources disagreed, and the resolution — trust the GHSA over
  npm's feed — was the right call on the evidence. It was also a bet that the feed was wrong rather
  than early, and a bet has a date on it that a sentence does not.

- **Fix**: the floor is `^0.6.1`, which clears both advisories against the package — the old
  symlink one and a new allocation-before-validation DoS, each affected up to 0.6.0. The
  `audit.ignore` entry is retired, `pnpm audit` reports nothing, and `pnpm-workspace.test.ts` fails
  if a version at or below 0.6.0 comes back.

- **Lesson**: **"there is nothing to upgrade to" is a measurement, not a property.** A comment
  asserting what does not exist elsewhere starts decaying the moment it is written, and the thing
  that made this one safe to hold — a test that fails when the version leaves the affected range —
  is what should carry any such claim. Prose records the reasoning; a test is what notices the world
  moved.

## Three copies of one number, and nothing holding them together, 30 September 2026

- **Issue**: the landing page states the screenshot's dimensions by hand — `next/image` reads them
  from the static import in a build, but under Vitest the loader returns a URL string, so they are
  written down. Those numbers are decided somewhere else entirely: `scripts/build-readme-shots.mts`
  captures at `VIEWPORT = { width: 1280, height: 960 }`, and `page.screenshot()` takes the viewport
  at scale 1. So the script's viewport, the two PNG files and the page's literals all held the same
  pair, with nothing connecting them. **No defect yet** — all three agreed.

- **What it would have cost**: re-shooting at another viewport changes the files and not the page.
  Explicit `width`/`height` win over the import, so the image renders stretched and the box reserved
  for it is the wrong shape — quietly undoing the CLS of 0 the section was measured at.

- **Fix**: the test reads the IHDR of both PNGs and asserts the rendered `<img>` attributes match
  them, and separately that the capture script's viewport is that same size — which fails on the
  change to the script rather than after someone runs `pnpm demo:shots`. Falsified three ways: a
  wrong literal, a changed viewport, and a file that is not a PNG (the signature check turns that
  into a named failure instead of two garbage integers).

- **Lesson**: **a constant copied from a generated artifact is a coupling, and a comment saying
  where it came from does not hold it.** The comment beside these numbers already explained why they
  are written by hand; it could not notice the day the artifact changed underneath them.

## A cost published from two runs, 30 September 2026

- **Issue**: ADR 057 and the release notes said the landing page's screenshot "costs two Lighthouse
  points locally — 96 to 94, LCP 2.7 s to 3.1 s". Re-measuring properly does not reproduce it. On one
  harness, back to back: **94 with the figure across nine runs, 94 to 95 without it across six, and
  LCP 3.0 s either way.** The figure becomes the largest contentful paint without making it later.

- **Cause**: the original pair came from two runs on two different builds taken on different days,
  and the 96 was measured on a shorter page — before the proof strip and the closing section existed.
  Two numbers from two states, subtracted, and written down as one cause. The cold-start run in every
  set reads 84 to 91, so the noise floor was visibly wider than the effect being claimed.

- **Fix**: fifteen runs, one server, one sitting, one variable — the figure removed and nothing else.
  The ADR bullet now bounds the cost at a point instead of asserting two, and says the LCP does not
  move. The no-figure set ran first, so warming favored the with-figure set and it still did not
  score higher, which is what makes the bound honest rather than merely smaller.

- **Lesson**: **a before-and-after pair is not a measurement of a difference.** Any A/B where the
  noise between repeats of the same build is bigger than the gap between builds needs repeats,
  interleaving and one changed variable — and if the "before" was a different page, there is no
  comparison at all. This project already knew it: the README warns readers not to compare its
  v0.7.0 Lighthouse row against v1.4.0 because the harness differs, and the same thing was done one
  table down.

## A flaky test that named the bug it exists for, 30 September 2026

> **The probe in this entry was wrong, and an external review caught it on 1 October 2026** — see
> "A probe that could not see what it was looking for" below. The remount is real; this entry's
> second bullet says it is not. The fix described here still stands on its own, because the test was
> also measuring at the wrong moment.

- **Issue**: `e2e/a11y.spec.ts`'s citation-chip contrast check failed twice in full-suite runs, once
  per theme, reporting `Expected: not ""` on `expect(chipBackground).not.toBe(bubbleBackground)` —
  which reads as "the chip is painted in exactly the bubble's color", the precise defect that test was
  written for. It was not that. Both values were the empty string, which is what `getComputedStyle`
  returns for an element no longer in the document.

- **The theory that was wrong, and nearly became a product change.** `message-list.tsx` computes
  `settled = !streaming || …` and `copyable = !isUser && settled && …`, and the assistant bubble is
  rendered bare when not copyable and wrapped in `<TurnActions>` when it is. So when a stream ends the
  bubble appears to move in the tree, which would remount the subtree and replace the chip — a
  specific, plausible mechanism that also explained the timing. **A probe disproved it**: tagging the
  live chip mid-stream with an attribute and focusing it, then waiting for the send button to return,
  found the tag still there and focus still on the chip. No remount, so nothing in the component was
  changed.

- **Fix, in the test only.** It waits for the stream to finish before measuring, which removes the
  window between Playwright resolving the locator and running the `evaluate` — the only place a
  re-render can leave a stale handle. The colors are not a function of streaming, so waiting costs
  nothing. A `not.toBe("")` on the chip goes first, so a detached read says it is detached instead of
  blaming the contrast. Twelve consecutive runs pass, and painting the chip `bg-muted` still fails both
  themes with real color values, so the test still does its job.

- **Lesson**: **a failing assertion's message is a claim about the cause, and it is only as good as
  what the test could distinguish.** This one could not tell "same color" from "no color", so it
  reported the bug it was named after. And a mechanism that explains the symptom is a hypothesis: the
  re-parenting story fit every observation and was still false, which one probe settled for the cost of
  a few minutes against a change to shipped code.

## The newest module was the weakest, and only mutation testing said so, 1 October 2026

- **Issue**: `lib/ai/answer-text.ts` builds the clipboard form of an answer — the prose plus a numbered
  source list. It shipped with five tests, all passing, and `lib/ai` is gated at 90% line coverage. It
  is also the only file added to Stryker's scope since the 86.5% baseline, so its mutants had never
  been run. **73.68%**: 5 of 19 survived, against 86.22% for the scope as a whole.

- **Three of the five were one gap, and it is the gap this project keeps finding.** Dropping `.sort()`,
  replacing its comparator with `() => undefined`, and flipping `a.marker - b.marker` to `+` all
  survived. The test named _"numbers the list by the marker rather than by position"_ supplies two
  sources and cites one, so after the filter a single element reaches the sort — and one element sorts
  identically however the comparator behaves. The name claimed ordering; the test could not observe it.
  Worse, the name described a different behavior than the body: what it actually pins is that a marker
  keeps its own number rather than being renumbered from one. It is renamed to that, and a new test
  supplies the sources out of order and asserts the whole string.

- **The other two were assertions loose enough to pass on anything.** `.trim()` on the answer could be
  deleted — nothing asserted it. And the `""` in `pageNumber === null ? "" : …` could be replaced with
  any string not containing the word "page", because the test read `toContain(filename)` plus
  `not.toContain("page")` rather than pinning the line. Both are `toBe` on the full output now.

- **Lesson**: **a passing suite over covered lines says the code ran, and a test's name is not
  evidence about what it can detect.** The README counts nine tests of this kind found by sorting
  the first mutation run's survivors, all of them in code that predated the run; this is the first
  found in code written after it. The reusable trick is in the shape of the failure: a
  collection operation tested with one element — sort, dedupe, join, reduce — cannot fail, and one
  element is the easiest fixture to reach for.

## A probe that could not see what it was looking for, 1 October 2026

- **Issue**: the entry above concluded that the answer is not remounted when a stream ends, from a
  Playwright probe that tagged the citation chip mid-stream and found the tag intact afterwards. An
  external review of the 1.9.0 diff said the probe was inconclusive and the original suspicion right.
  It is: a unit test that re-renders `MessageList` with `streaming` flipped shows the assistant bubble
  is **a different DOM node** afterwards. `copyable` turns true, the bubble gains a `<TurnActions>`
  parent, and React rebuilds the subtree, parsing the prose a second time.

- **Why the probe could not see it.** It ran against the fake chat model, whose chunk delay is 0 ms,
  so the stream had finished before Playwright resolved the chip. What got tagged was already the
  post-remount node, and a node compared with itself is always the same node. **The probe asserted
  something true of the wrong moment**, which is the shape of the two entries before this one.

- **And two of the review's own rows do not reproduce**, which is worth keeping because it cuts the
  same way. Its evidence table and regression test have a keyboard user focusing a chip mid-stream;
  no chip exists then. `Streamdown` withholds `[1]` while text is streaming — it could be the start of
  an incomplete link — so the answer renders no buttons at all until it settles, on `main` as well as
  here. The test it supplied fails on both branches at its first query, not at the assertion. The
  defect is real; that consequence of it is not reachable. What is measurable is the rebuild itself: a
  second parse of the prose, and a subtree a screen reader may have been reading.

- **Fix**: the wrapper is now always rendered for an assistant turn and only the copy control is
  conditional, so the bubble keeps its place in the tree. The regression test asserts node identity
  across the flip, because the rendered output is identical either way. It fails without the fix.

- **Lesson**: **a probe needs to be checked against the moment it claims to measure, not only against
  the thing it claims to measure.** Timing was the whole experiment here, and the harness quietly
  removed it. The general guard: when an experiment's result is "nothing happened", confirm the setup
  could have observed something happening — the same question this file keeps asking of tests, now
  asked of a measurement.

## Three claims on the page whose job is checkable claims, 1 October 2026

Raised by an external review of the 1.9.0 diff. Grouped because they are one failure: the landing page
was written and tested against itself rather than against the things it points at.

- **"The method behind each number is in the about page" — `/about` has no numbers.** Its own header
  comment says so: _"No numbers here — they belong in the README, and two copies of a measurement is
  one copy that goes stale."_ That is a good rule, and ADR 057 recorded a decision that contradicts it.
  A reader following the link to check a figure found nothing, from the one section whose job is to make
  figures checkable. The strip now links to the README's Numbers section, which states each method.

- **"On a branch where the model never runs" is false for a follow-up.** On the refusal branch the
  route calls `rewriteQuestion`, which calls `generateText` with the chat model, and only gives up if
  the rewritten query also retrieves nothing. The route's own comment says this, and `/about` says it
  correctly. What is true, and is what the page says now, is that the model never writes the reply. The
  test asserted the wrong half of it, so it pinned the error in place.

- **In dark mode the screenshot had no text alternative.** The light image carried the description and
  `dark:hidden`; the dark one was `aria-hidden`. In dark mode `display: none` removes the first from the
  accessibility tree and the attribute removes the second, so a screen-reader user got the caption and
  nothing else. The unit test could not see it — jsdom applies no CSS, so it saw exactly one described
  image and asserted that. Both images carry the description now, and the test counts both.

- **Lesson**: **a test written from the same belief as the code confirms the belief, not the
  behavior.** All three held for a release because each was pinned by an assertion derived from the
  page rather than from the thing the page describes. The one that would have caught two of them is
  cheap and was missing: follow the claim to its source — open `/about`, read the route — instead of
  asserting that the sentence is present.

## A guard that counted lines where it meant messages, 2 October 2026

- **Issue**: the follow-up rewrite skips a conversation of one, because a first question has no earlier
  turn to recover a subject from. The guard read `history.split("\n").length < 2` on the joined
  transcript — lines, not messages. A single question containing a newline, from Shift+Enter or a paste,
  reads as two lines and passes it. On the refusal branch that spends a model call the guard exists to
  prevent, and shows the reader a "Searched for" line for a rewrite of their own first question.

- **Fix**: count the messages that carry text, then join them. The test asks with
  `"How much is the deposit?\nAnd when is it due?"` as the only message and expects no model call; it
  fails on the old guard.

- **Lesson**: **a count is only as good as the thing it counts, and joining collapses the distinction.**
  The transcript was built for the prompt, where lines are the right unit, and then reused for a
  decision where messages are. Both readings are reasonable on the same string, which is why the bug
  survived review: the code looked like it was counting turns.

## An assertion standing in for a guarantee it could not reach, 2 October 2026

- **Issue**: the landing page links `/local` with a plain `<a>`, because ADR 028 gives that route its
  own Content Security Policy and a client navigation would leave the landing page's governing it. The
  unit test named for that — _"points at local mode with a document navigation, not a client one"_ —
  asserted `href="/local"` and the absence of a `data-prefetch` attribute. **Nothing emits that
  attribute.** A `next/link` renders as a bare anchor under jsdom, so the test passed on exactly the
  regression it was written to prevent. Verified by swapping the anchor for a `<Link>`: the unit test
  stayed green.

- **Fix**: an E2E that counts document requests, as `a11y.spec.ts` already does for the privacy page
  and the footer. With the `<Link>` in place it fails — `Expected length: 1, Received length: 0` — and
  the unit test now claims only the destination, with the reason the rest cannot live there.

- **Lesson**: **an attribute that no code emits is not a guard, it is a sentence.** `not.toHaveAttribute`
  on a name nothing produces cannot fail, and it reads like a check — which is worse than no check,
  because the test's name then promises the guarantee. The question that catches it is the one this file
  keeps returning to: what would make this fail? If the answer needs a browser, the test belongs in one.

## The question kept the remount the answer was fixed for, 2 October 2026

- **Issue**: the answer stopped being rebuilt at the end of a stream when its wrapper became
  unconditional. The question had the same flip and kept it: `deletable` turns true at that same
  moment, so the question bubble gained a `<TurnActions>` parent and React rebuilt it. It was left
  because the fix looked like a layout change — an unconditional wrapper renders an empty controls
  slot, and the row's `gap-1` would put 4px beside the bubble.

- **Fix**: `TurnActions` renders no slot until it has a control to put in it, so the wrapper costs
  nothing before then and can be unconditional. Two tests: the question's element survives the flip,
  and no `[data-turn-actions]` exists while there is nothing to reveal. Both fail without the change.

- **The layout worry was unfounded, and measuring said so in a minute.** The bubble's bounding box is
  identical before and after the controls appear, at 1280px and at 412px with a question long enough
  to reach its 85% ceiling: the row is `justify-end`, so the bubble stays flush right and the controls
  take space that was empty. The deferral cost more than the check would have.

- **An intermediate version shipped nothing because a test caught it.** The guard was first
  `Children.count(children) === 0`, and `Children.count` counts `null` slots — with two conditional
  controls both absent it returns 2, not 0. `Children.toArray(children).length` is the one that drops
  them. The empty-slot test failed immediately, which is the entire reason to write the test that
  asserts the absence rather than only the presence.

## A provenance check a stale copy could satisfy, 2 October 2026

- **Issue**: every figure on the landing page's proof strip is checked against "a committed report",
  which the 1.9.0 review pointed out means the README for three of the four — prose typed beside the
  page, so editing both together passes for any value. The fix was to have `pnpm test:mutation` write
  a committed `eval/mutation.md` and read that.

- **The first version of that fix did nothing, and running it said so.** Adding `eval/mutation.md` to
  the list of sources left the check a union: with the run reporting **86.33% of 856** and the page
  still saying **86.81% of 849**, the test passed, because the stale README sentence still contained
  the old figure. A test over a union of sources is only as strict as its loosest member.

- **Fix**: the mutation figure gets its own assertion, against `eval/mutation.md` alone — the `<dt>`
  value and the mutant count from its `<dd>`. It fails on the page as it stood, which is how the stale
  86.81% was found rather than shipped. Falsified the other way too: nudging the published score to
  86.99% turns it red.

- **Lesson**: **adding a stricter source to a permissive check does not make the check stricter.** The
  shape to look for is `sources.join()` plus `includes` — every figure can be satisfied by any file,
  so one hand-written file licenses everything. The one that works names which file owns which number.

## A smaller image that bought nothing, 13 October 2026

> **Corrected on 13 October 2026** — see "A measurement that could not see its change" below. The
> fifteen runs used Lighthouse's mobile profile, where the phone fetches the same 750w image in both
> versions, and the sizes quoted here mix candidates from two viewports. On the desktop preset, where
> the image does change: 1080w at 67.0 KB to 640w at 30.3 KB, performance 100 and LCP 0.66 s in both.
> The conclusion holds, for a different reason than the one given.

- **Issue**: the product screenshot rendered at the full 64rem shell on a desktop — about a viewport of
  product UI, with empty space beside it — and it is the page's largest contentful paint. Moving it
  into a two-column row from `lg` and narrowing `sizes` from 64rem to 38rem was expected to help the
  score as well as the layout.

- **It halved the bytes and changed the score by nothing.** The browser now takes the 640w candidate at
  27.7 KB, where it took 828w at 42.8 KB on a phone and 1080w at 64.5 KB on a desktop. Fifteen
  Lighthouse runs on 2 October: **94 in every one**, the same as before, with LCP 3.0 s → 3.1 s and
  CLS 0 either way.

- **Third measurement, same answer.** Position and `priority` were measured in September; removing the
  figure entirely was measured on 30 September and moved the median by at most a point. The LCP here is
  the request chain — HTML, then CSS and JS, then the image discovered and fetched — and 27.7 KB at the
  simulated 1.6 Mbps is about 140 ms of it.

- **Kept anyway, for the reason it was asked for**, which was never the score: the figure took most of
  the fold and the space beside it was empty. Recording that the performance half failed is the point —
  the alternative is a commit message implying an optimization that did not happen.

- **Lesson**: **a payload win is not a score win, and the difference is where the time goes.** A
  3-second LCP made of waiting cannot be fixed by sending less; the only lever that moves it is removing
  a step from the chain. Measure which of the two you have before optimizing the one you assume.

## A patch release that stopped the meter, 13 October 2026

- **Issue**: Dependabot's group bump turned one integration test red — a reader who closes the tab
  mid-answer is no longer metered and the turn is not stored. Not flaky: 3 of 3 on the bump, 2 of 2
  on develop. Bumping `ai` alone reproduced it, and bisecting the seven releases after 7.0.118 put it
  at 7.0.127, whose changelog reads "cancel merged UI message streams when the consumer disconnects".

- **The route had been relying on an SDK gap.** It forwards no `abortSignal`, so a disconnect did not
  stop generation, but only because `createUIMessageStream` drained the model stream with no way to
  cancel it. The backlog entry that added the test said an `ai` upgrade could remove that half; a
  patch release did.

- **Fix**: `result.consumeStream()`, unawaited, the SDK's documented way to run a stream to completion
  server-side. It never rejects, so it leaves no unhandled promise. Falsified on 7.0.127: 3 of 3 red
  without the line, 3 of 3 green with it.

- **Lesson**: **a guarantee that rests on what a dependency fails to do breaks in a patch release.**
  The test was written to pin an absence in our code, and it caught a change in someone else's; the
  fix moves the guarantee into a call the route makes.

## A cause called upstream one layer too early, 13 October 2026

> **Narrower than stated, corrected on 13 October 2026** — see "A fix that covered the case its tests
> chose" below. The hook as first shipped restored only a collapsed selection, so one reaching into
> the growing text from an earlier node still lost its tail.

- **Issue**: a selection made in an answer while it streams was lost. On 2 October a `MutationObserver`
  recorded `characterData` on the text and `childList` on its `<p>`, and the write-up concluded the
  markdown renderer re-parses rather than appends — "upstream of this repository" — and parked the
  test as `fixme`. The plan for this release said to link the upstream issue.

- **Looking for that issue is what undid it.** Before drafting one, a probe on a bare `<p>` in
  Chromium: `nodeValue = old + new` loses a selection, `appendData` keeps it. React's
  `commitTextUpdate` is `textInstance.nodeValue = newText`. So the `characterData` mutations were
  React's, and no renderer built on React could have kept the selection by appending. The issue would
  have asked Streamdown for something it cannot do. The same probe in jsdom behaved identically, which
  also made the backlog's "jsdom models no selection at all" false — the reason given for having no
  fast test.

- **Fix**: `useKeptSelection` records the selection as offsets into the answer's text on
  `selectionchange` and, when a commit has collapsed it, restores it. Two component tests (it survives
  a token; one the reader cleared stays cleared), each falsified. The E2E is un-parked and runs on a
  third server whose fake model waits 120 ms a chunk, since at the suite's instant stream the answer is
  finished before it can be selected: 5 of 5 with the hook, 3 of 3 red without.

- **Lesson**: **"upstream" is a claim about the layer below, and it needs the layer below
  reproduced.** The measurement was right and the attribution skipped a layer: React sits between the
  renderer and the DOM. A ten-line probe on one text node, run before writing "not ours to change",
  would have pointed at the fix two weeks earlier.

## A guard fixed without its boundary, 13 October 2026

- **Issue**: 1.9.1 changed the follow-up rewrite's guard to count spoken messages rather than lines
  (`spoken.length < 2`), with a test for the case that motivated it — a first question containing a
  newline. The mutation run for the release kept `< 2` → `<= 2` alive: every test sent one message or
  three, so nothing stood on two.

- **Two is a real conversation**: the reader stops the first answer before any text arrives, then asks
  "how much?". The assistant turn has no text and drops out, the first question still carries the
  subject, and a guard at `<= 2` would have refused without trying.

- **Fix**: a test with exactly that history, which fails on the mutant applied by hand. The re-run:
  86.45% of 856, one more killed, and the surviving mutants on this release's lines sorted — three in
  the fake model's delay setting, killed only by the browser test outside Stryker's scope, and two that
  change behavior only for a conversation no client produces.

- **Lesson**: **a fix to a threshold needs a test on the threshold.** The test written with it pinned
  the bug report's input, which was one message; the boundary the change actually moved was two.

## A fix that covered the case its tests chose, 13 October 2026

- **Issue**: the 1.9.1 release review found that `useKeptSelection` restored a selection only when a
  token had collapsed it. React rewrites one text node per token, and the DOM moves only the boundary
  inside that node: a selection made entirely within it collapses, but one that starts earlier — in a
  bold run, a citation chip, an earlier paragraph — and ends in it is shortened instead. The hook saw
  a selection that was not collapsed, returned, and then recorded the shortened one as the reader's.

- **Every test chose the case that worked.** Both component tests and the E2E selected the first eight
  characters of the first text node, so all three ended inside the node being rewritten. A cited
  paragraph is usually several nodes, which makes the untested shape the common one.

- **Fix**: restore whenever the live offsets differ from the recorded ones, not only when collapsed.
  Two tests, from inside bold into the growing text and from an earlier paragraph into it, fail on
  the shipped hook (`"cording"` where `"cording to the"` was selected) and pass now. The E2E also
  asserts that the answer grew after the selection was made, since a stream that had already ended
  would have let it pass with nothing to survive.

- **Lesson**: **a test's input is a claim about which cases matter.** "Select the first eight
  characters" was the easiest selection to script, and it was the one shape the mechanism handled. The
  failure was in the mechanism's own description — a boundary moves only inside the replaced node —
  and reading that sentence for what it excludes would have named the missing test.

## A measurement that could not see its change, 13 October 2026

- **Issue**: the review also found that the fifteen Lighthouse runs behind "A smaller image that
  bought nothing" ran the mobile profile, 412 px wide. Below 1024 px `sizes` resolves to `100vw` in
  both versions, so the image fetched was byte-identical before and after: the runs could not have
  shown a difference. The sizes quoted mixed candidates from two viewports, and "27.7 KB at the
  simulated 1.6 Mbps" paired the desktop image with the mobile network.

- **And `sizes` overshot.** 38rem is three fifths of the 64rem shell, but the shell's width includes
  its gutters and the columns share a gap: the figure renders at 35.1rem from 1280 px up. At 2x the
  browser took 1920w at 79.3 KB; `35rem` takes 1200w at 72.4 KB. 1x is 640w either way.

- **Fix**: `sizes` is 35rem, measured. Re-measured on the desktop preset, five runs per build: 1080w at
  67.0 KB with v1.9.0's 64rem, 640w at 30.3 KB now, performance 100 and LCP 0.66 s in both. The entry
  carries a correction; its conclusion stands, for a different reason — on a phone nothing changed,
  and on a desktop there was nothing to buy.

- **Lesson**: **a before-and-after first has to show it saw the change.** Logging which image each
  run fetched would have shown 750w twice. The 1.9.0 entry about two runs was about too few
  measurements; this one is about fifteen of the wrong thing, which repetition only made look sturdier.

## A cost the decision record understated, 14 October 2026

- **Issue**: ADR 058, which unlinks every marker in a reply that declines, said the unlinked passages
  "stay reachable from the source panel". Writing the note that tells the reader so meant finding that
  panel, and there is none to find: a citation chip is the only thing on the page that opens a passage.
  Unlink the chips and the warranty reply's relevant `[7]` is unreachable from that reply at all.

- **Why it mattered**: the sentence sat in the Consequences section, where it softened the one cost
  the decision admits. A reader weighing "link nothing" against "keep the links" would have read the
  price as a click moved somewhere else, when it is the passage gone from that turn.

- **Fix**: the ADR states the cost as it is, and the note the reader sees promises nothing about where
  the passages went.

- **Lesson**: **a consequence is a claim about the code, and it gets checked like one.** Every other
  sentence in that ADR was traced to `eval/refusals.md` or the prompt before it was written; the one
  that was not came from the design as first sketched, and it described a page that does not exist.

## The price of a rule, counted rather than illustrated, 14 October 2026

- **Issue**: ADR 058 chose to unlink every marker in a reply that declines, and named its cost with one
  example — the warranty reply, whose `[7]` pointed at a relevant passage. One example reads like an
  edge case. The re-run eval unlinked 35 replies across three runs, and reading each one put 10 of
  them in the warranty shape: a cited clause stating a fact the question was reaching for. The price
  is 29% of the unlinked replies, not one.

- **The mutation run found two gaps in the same change.** The plural invented-marker note — the exact
  words the clipboard now sends — was tested only in a component test, which sits outside the mutation
  run's scope, so its separator and plural branch survived. And `markerVerdict` sorted a list whose
  only reader filters it by membership: three mutants survived because no order was ever observable.

- **Fix**: the count and the rule for reading it are in the ADR, so it can be redone. The note is
  pinned whole in `lib/ai`; the sort is gone rather than tested.

- **Lesson**: **an example is not a measurement of a cost.** The decision may well stand at 29% — a
  structural rule was the point — but the record has to let a reader weigh the number, not the
  anecdote. Mutants that survive on a sort nobody reads are a deletion, not a missing test.

## A trigger that waited out a phrase it had already identified, 14 October 2026

- **Issue**: ADR 058 matched one opener exactly and named its trigger for widening: "until a run shows
  the miss costs more than one reply in sixty". The release review laid out every committed report
  since the opener existed: one miss in each of the three 60-reply reports, every one opening "The
  documents do not specify", every one a real decline citing a relevant fact.

- **Caught by me, reviewing the decision**: the trigger measured a rate, and this was not a rate.
  It was the same phrase three times out of three, so whether a reader could click a refusal's marker
  depended on which synonym the model picked. And the ADR's own argument already covered it: the
  looser match was rejected because "do not require" begins true answers, while it called "do not
  specify" a decline in every use.

- **Fix**: the detector reads exactly two openers, and ADR 058's amendment states the rule that keeps
  it from becoming a heuristic: a phrase joins only if it has opened a decline in a committed run and
  is a decline in every use. The prompt still asks for "cover" only, so it is byte-identical and the
  measured behavior still describes it.

- **Lesson**: **a threshold for noise is the wrong test for a pattern.** "Wait until it costs more"
  fits a miss that varies; a miss that repeats the same words is identified already, and waiting only
  keeps it shipping.

## A re-run that left its own sentences behind, 14 October 2026

- **Issue**: #444 re-ran the refusal eval and committed new counts, while the README and ADR 058 kept
  quoting the previous run — "2 of the golden five in each run", which no run in the new file showed.
  The commit even edited the lines directly beneath them. Found by the 1.10.0 release review.

- **Fix**: the README quotes the latest report as a range, and `README.test.ts` now reads the report's
  table and fails when the sentence and the file disagree; changing the range to the old one turns it
  red. ADR 058 keeps its numbers as what was measured when it was decided, the way ADR 055 scopes its
  own.

- **And the excerpt code shipped with this fix had five surviving mutants on first run.** Two were
  redundant code — an empty-quote branch and a `trimEnd` that nothing could reach — deleted rather than
  tested. Two were real gaps: no quote exactly at the 60-character limit, and no word longer than it,
  because the emoji test happened to have a space just past the cut. One was an equivalent `> 0`,
  removed by writing the condition as the `-1` it really is. Writing the first test had already caught
  a word that fit exactly being dropped.

- **Lesson**: **a number copied out of a generated file needs a test the next generation can fail.**
  Every other figure in the README was already pinned this way; the one that was not is the one that
  went stale.

↳ **The same miss, three sentences deeper, found by the pre-release check.** Scoping ADR 058's rates
sentence left three others describing #444's report as "the committed" one: 59 of 60 on the opener,
the one "do not specify", and the price of 10 of 35 — which a reader redoing it on the current file
would count as 12 of 38. A decision record cannot be pinned the way the README is, because its
numbers are meant to stay those of its moment; what it can do is name the run each one came from, and
now it does.

↳ **And a comment that promised more than its code.** The excerpt said it never halved "an emoji or an
accent", and it cut by code point: a ZWJ family, a flag, a skin tone and a decomposed "é" each lost
their second half at the cut. It now cuts by grapheme with `Intl.Segmenter`, and one test holds all
four, failing on the code-point version.

## A guard that pinned more than it guards, 16 October 2026

- **Issue**: the test keeping sprintf-js's "unreachable" honest checked that argparse 1.0.10's only
  dependent was `mammoth@1.13.0`. The path it guards is mammoth → argparse 1 → sprintf-js; mammoth's
  version is not part of it. mammoth is a caret dependency with five releases this year, and
  Dependabot bundles minor and patch bumps into one weekly group, so the first mammoth release would
  have turned that whole group red over a path that had not changed. Found by the 1.10.1 release
  review, reproduced by bumping only mammoth in the lockfile.

- **And its comment pointed at the wrong remedy.** It said that when the first test fails, "a fix or
  another path has arrived: delete this block". A new path fails the second or third test, never the
  first, and argparse 1 accepts only `~1.0.2`, so no fixed sprintf-js can reach the tree on its own.
  Followed literally, the comment would have deleted the guard while the advisory still applied.

- **Fix**: compare dependents by name. It passes with mammoth bumped and still fails when a second
  package depends on argparse 1. The comment now gives each test's failure its own meaning: the first
  means sprintf-js left or was overridden, and the block goes; the other two mean the path changed,
  and it gets checked before anything is deleted.

- **Lesson**: **a guard should fail on exactly what it guards.** Every extra fact pinned — a version, a
  count — is a way to go red on a change that is fine, and a guard that cries wolf on routine bumps
  teaches people to delete it.

## A reason for waiting that fit what was already shipped, 18 October 2026

- **Issue**: when the live site first met "The documents do not mention…", the backlog kept it out of
  the declining openers as "less plainly a decline" than "specify", on the strength of one
  counterexample: "The documents do not mention any fee for early termination [2]" reads as an answer
  about what the documents say. I put "specify" in its place, and it read exactly the same. The
  counterexample did not separate the new phrase from one already on the list, so it was never a
  reason, only a hesitation written as one.

- **Fix**: the phrase was measured first, as the entry offered: the handbook's adjacent questions went
  into the refusal eval, and "do not mention" opened 2 of the 90 replies in the committed run. It now
  unlinks like the other two, and ADR 058's amendment records what does separate the cases: the verb.
  "Cover", "specify" and "mention" are about what the text contains, so they open with an absence no
  passage can back; "require" is about what the rules do, so it can open a true answer.

- **Lesson**: **test a reason for excluding something against what you already included.** An argument
  that would also exclude a member of the list is not about the candidate; a rule that names the
  property instead — here, the verb — is the one the next candidate can be judged by.

## A claim measured by reading, from a report that could not show it, 18 October 2026

- **Issue**: the README says the refusal runs had "no out-of-range marker", and links
  `eval/refusals.md` as the evidence. I traced the claim to the harness's first version (#348),
  which scored with `cites()`: that counts only in-range markers and skips invented ones silently.
  Since #444 the harness reads `markerVerdict()`, which reports `invented: []` for every declining
  reply by design, one note per reply. Either way no column ever counted the claim. In the committed
  report, 38 of the 60 replies were declines carrying markers, none range-checked, and 12 of them
  topped out at `[7]` or `[8]` with no record of how many passages each question got.

- **Fix**: `eval:refusals` counts out-of-range markers on every reply, whatever its form, with
  `unresolvedMarkers`, as the report's last column, and each answer records its passage count and its
  out-of-range markers, so the claim can be checked from the committed file alone. `README.test.ts`
  now requires "no out-of-range marker" and "nothing is invented" to appear exactly when every run of
  every set counts zero, and reads columns by header, so a missing column fails rather than reading
  as zeros.

- **Lesson**: **a claim linked to evidence should be checked against what the evidence can show.**
  The report was real, and the claim was probably true; the link between them was never there. The
  pin that guards the numbers next to it never guarded this sentence, because there was no number to
  pin.

## A premise read from one report's totals, 19 October 2026

- **Issue**: the backlog entry on repeated runs said that "in both reports the per-run columns never
  differ: every question scores the same in all three runs", and drew its lesson from that: variance
  within a session "looks close to none". It was read off one row of one report, the chunk sweep's
  23, 23, 23, and written about both. The 1.11.0 release review read the other report: its per-run
  columns differ in every row, 6 of its 72 question-settings split 2–1 within a session, and 2 of 72
  in the chunk report too, where at 400 characters two questions flipped in opposite directions and
  left the totals equal. The entry's own example had split 2–1.

- **Fix**: the entry now gives the split counts, read from the verbatim run headers, and keeps the
  advice, which still holds: within a session the runs mostly agree, while the same question at the
  same settings went from 0 of 3 to 3 of 3 between sessions. Neither verdict moves, because both
  rules keep the default on any loss or tie.

- **Lesson**: **equal totals are not equal rows.** A per-run total can match while questions trade
  places underneath it, so a claim about every question has to be read from the questions. And a
  sentence about "both reports" needs both reports opened.

## A fallback decided over the passages in hand, not the corpus, 21 October 2026

- **Issue**: `citesExpected` was changed to prefer a passage holding the whole expected quote, and to
  fall back to any overlapping one when no passage holds it, as when a quote crosses a chunk
  boundary. It decided "no passage holds it" over the passages retrieved for the question. So the
  case the change was written for, chunk 8 beginning inside the guest-stay quote and sharing one
  word, still counted whenever chunk 7, which holds the quote, was not retrieved with it. Its test
  always supplied both chunks, the one arrangement where the fallback never runs. Review also found
  the report's "answer retrieved" column still overlap-only, so it could mark the model as having had
  the answer when retrieval had missed it, and the choice made once across every expected span rather
  than per span.

- **Fix**: one rule, `isAnswering`, decided per span against every stored chunk, used by the scorer,
  the retrieved column and the oracle. One test retrieves chunk 8 alone; another mixes a span held
  whole with one crossing a boundary. Each fails against the version it replaces.

- **Also caught**: the ADR amendment beside it counted seven questions flipped where the table shows
  six, and quoted the model's "two months" from the oracle transcript as the three-passage answer,
  which the report does not keep.

- **Lesson**: **a fallback is only as right as the set it is decided over.** "When no passage holds
  it" read naturally against the list in hand, and the question was about the corpus. A test that
  supplies every chunk cannot reach the case where one is missing.

## A claim about the page made from the report, 24 October 2026

- **Issue**: ADR 061 and the backlog said the demo's starter questions, asked in order, are the path
  a stranger clicks through, and the backlog rated the case high on that strength. The page shows the
  starters as buttons only in an empty conversation, so after the first the other two have to be
  typed. The same paragraph said the third starter then answered correctly in all three runs; run 3
  only declined. The README's guard for that sentence checked that every run's reply was unlinked,
  which a plain decline also satisfies, so it would have kept the sentence through exactly that drift.
  The About page's "made it more common" was also wrong for the kind of reply it named, whose count
  did not move. The 1.12.0 release review found all four.

- **Fix**: the ADR and the backlog say the second and third starters are typed, rate the case
  medium, and say two of three runs answered. The README states what the table can show, that the
  third opens by declining the first two in every run, and the guard checks that phrase alone. The
  About page names both kinds and says the change made such replies more common overall.

- **Lesson**: **a claim about what a reader sees needs the page, not the report.** The harness asks
  questions in an order the interface does not offer, and the sentence described the harness. And a
  guard that reads a column checks only what that column distinguishes.

## A validation the route never did, found in a dependency's changelog, 9 November 2026

- **Issue**: Dependabot moved `ai` to 7.0.158, and the changelog for 7.0.155 said `streamText` no
  longer validates messages against the `ModelMessage` schema. Checking what the chat route validated
  itself found almost nothing: `parseMessages` asked for a `role` and a `parts` array, plus the size
  bounds. `convertToModelMessages` passes on whatever arrives — a `system` turn as a second system
  prompt, a `file` part as model input that `MAX_TOTAL_CHARS`, which counts text, never counted (a
  URL part is downloaded server-side; the SDK blocks private addresses). The removed check would not
  have stopped either, since both are valid `ModelMessage`s. The page sends neither, so no test did.

- **Fix**: `parseMessages` moved to `lib/ai/request-bounds.ts` and returns the turns reduced to text.
  A turn that is neither `user` nor `assistant`, or a question with any other part, gets a 400; an
  assistant turn's tool, reasoning and data parts are dropped, because a live conversation sends them
  back. The route keeps no other copy of the messages, so the model, the rewrite and the bounds read
  the same text. The two new route tests fail against the old route, and the module scores 100% under
  mutation.

- **Lesson**: **a check inherited from a dependency is not one you own**, and this one was not even
  the check it seemed: the layer that went away validated shape, not trust. What to ask of a request
  body is what reaches the model, not whether it parses. And a suite written from the client's side
  sends only what the client sends; at a trust boundary the inputs worth testing are the ones the page
  never produces.

## A contrast claim nobody measured, 9 November 2026

- **Issue**: two entries above say `text-muted-foreground` on `bg-muted` is "a designed pair that
  passes", one of them after six axe scans stayed green. None of those scans held muted text on the
  bubble, and the pair is 4.34:1 in the light theme, under AA's 4.5:1: shadcn's `oklch(0.556 0 0)`
  on `oklch(0.97 0 0)`. The refusal panel's paragraphs and the "Searched for" line sit exactly there.
  The first axe scan of a refusal panel, in the new end-to-end test for the mismatch panel, failed on
  it, and the existing panel failed the same way.

- **Fix**: `--muted-foreground` darkened to `oklch(0.53 0 0)`: 4.84:1 on the bubble and 5.28:1 on
  white, the move `--destructive` had already made. A scan of the demo's refusal panel joins the axe
  suite in both themes; with the old token it fails in light.

- **Lesson**: **a contrast claim is a number, and for a neutral grey in OKLCH it takes one line to
  compute**: luminance is L³. Both entries reasoned from what axe would say rather than from what it
  had scanned. "axe clean" covers the pages scanned, and no scanned page held this pair — so the note
  warning that axe is a lower bar than it sounds fell under that same bar.

## A refusal that named its cause in the panel and not in the sentence, 10 November 2026

- **Issue**: the 1.13.0 release review found that a mismatch still opened with "I couldn't find
  anything relevant to that in the documents I can search", the claim ADR 062 rejects because nothing
  was compared, and then showed a panel saying nothing could be searched. The release made the
  panel's copy exhaustive over the reasons; the sentence above it stayed one constant for all three.
  Copy puts that sentence alone on the clipboard, and `messages.content` stored it against a
  `refusal_reason` that said otherwise. The route test checked the streamed and stored reason, never
  the text.

- **Fix**: `REFUSAL_REPLIES`, a `Record<RefusalReason, string>` beside the constant, read by the
  route's stream and its `persist` and by local mode's transport. A mismatch says "I couldn't search
  the documents here for that."; the other two reasons keep the sentence they had. A fourth reason
  now fails to compile in the sentence as it already did in the panel. The route test asserts the
  streamed and stored text, and fails against the old route; the end-to-end test asserts the old
  sentence is gone.

- **Lesson**: **a new member of a union is a question for every reader of the old value, not only
  the one being designed.** The panel was made exhaustive because it was the thing being built; the
  sentence was a constant, and a constant cannot fail to be exhaustive, so nothing asked. A test that
  asserts the reason and not what the reader sees has tested the page's model, not the page.

## A repair that could not repair its own failure, 11 November 2026

- **Issue**: the 1.13.0 release review ran `pnpm db:reembed --apply` with the configured embedder
  failing. It printed "10 discarded and re-embedded." when nothing had been: the exit code was right
  and the sentence above it untrue. The document ended `failed`, with no vectors and the raw provider
  error on the reader's page. With the configuration fixed, a second run re-embedded 0 documents and
  exited 0, because the plan reads stored vectors and a discarded one is not stored. A rate limit
  halfway did the same to the rest of a document: everything still stored was the configured
  model's, so the plan counted nothing foreign.

- **Fix**: `--apply` re-embeds in place. `reembedFromOtherModels` selects the vectors the configured
  model did not write, embeds them, and writes each over the old one with its label, a batch at a
  time, leaving status alone, with nothing discarded first. A failure leaves the rest
  as they were, so the plan still lists them and the same command continues. Each document's line is
  built from the result and the exit code from what is left. The integration test fails the
  provider on the second batch: no chunk is left without a vector, the document stays `ready`, and a
  second run finishes.

- **Lesson**: **a repair should be safe to run again after it fails, and the way to get that is never
  to pass through a state the next run cannot see.** Discard-then-rebuild had one; writing the new
  value over the old has none. The false line had the same root: printed after the action rather
  than from its result, it was the plan formatted as an outcome.

## A log line a search for logging could not find, 11 November 2026

- **Issue**: the 1.13.0 release review found that the mismatch notice was logged as
  `console[notice.level](notice.line)`, which a search for `console.warn` or `console.error` across
  `app` and `lib` does not match; the review's own search missed it. The privacy page promises that
  document contents and message bodies are never written to logs, and the next audit of that promise
  will be such a search. The same line named the workspace by id, which the request path the
  platform logs beside it already carries. And ADR 062 called it the first line the server logs,
  when `auth.ts` already logs one on the `createUser` path.

- **Fix**: the route calls `console.error` or `console.warn` by name. `unreadableEmbeddingsNotice`
  takes no workspace, and its line carries models and counts only; `db:reembed`'s report names the
  workspaces. ADR 062's sentence now says what the line holds instead of claiming a first.

- **Lesson**: **code that a promise depends on should be findable by the search that would audit
  the promise.** A computed member call is ordinary JavaScript and invisible to grep, so the one line
  that most needed checking against "never logged" was the one a check would skip. And before adding
  an identifier to a log line, look at what the platform writes beside it: here the URL said it
  first.

## A window reasoned about for the constraint and not for the backfill, 11 November 2026

- **Issue**: ADR 062 deferred its `CHECK` to 1.13.1 because a migration is applied before its deploy
  and 1.12.0 keeps writing unlabeled vectors until 1.13.0 is serving. The same window applies to the
  backfill in `0011`, and nothing covered it: an upload processed by 1.12.0 after the migration is
  stored with no label, so 1.13.0 cannot retrieve it, while the document reads `ready` and the
  refusal panel lists it as answerable. The 1.13.0 release review reproduced it on a database built
  by 1.12.0's code. An instant rollback opens the same window.

- **Fix**: the release closes it once the deploy is serving: `pnpm db:reembed` against production
  and Preview, and if anything is listed `unlabeled`, `0011`'s `UPDATE` again, which reads only
  unlabeled rows and re-embeds nothing. ADR 062 records the window, the rollback case, and that the
  `CHECK` cannot be added while an unlabeled row remains.

- **Lesson**: **a window found while reasoning about one statement of a migration applies to every
  statement in it.** The constraint was deferred precisely because the old code keeps writing; the
  backfill was treated as a one-time event, when it is a snapshot of the rows that existed when it
  ran. Expand/contract has a gap on both sides, and the old release's writes land in it.

## A privacy promise its own test could not check, 11 November 2026

- **Issue**: a review of the shipped application found the privacy page saying, in bold, that
  nothing about a guest is written to the database. One guest question to the demo wrote two
  `usage_events` rows: the guest cookie's id, a hash of the network address, the workspace and the
  token counts, kept 30 days. The terms page, the README, the `/account` guest notice and the account
  API's response said the same in their own words. The terms page also said a signed-in demo
  question is saved to the reader's history, which stopped being true at ADR 040, and a test pinned
  that sentence under a comment describing the route as it was before. Both claims passed their
  tests on every run, because the tests read the page.

- **Fix**: each sentence now says what is stored: a guest's questions and answers, never; the usage
  counts the demo's limits read, against the cookie's id and a hash of the address; and no demo
  conversation, signed in or not. A new route test asks the demo one question as a guest and asserts
  the two rows and no conversation; the signed-in demo test already asserted no conversation. The
  page tests now pin only that the pages say what those route tests prove.

- **Lesson**: **a claim about the system is pinned through the system, not through the page that
  states it.** A test that reads the sentence protects the wording and cannot notice the code moving
  underneath, which is how one sentence went wrong in both directions in turn. `e2e/cookies.spec.ts`
  already worked this way, failing on any cookie the page does not name; rows needed the same.

## A Preview database that was a copy of production, 13 November 2026

- **Issue**: the 1.13.0 smoke test pushed a throwaway branch, and its build failed `db:check`
  against a database one migration behind the release. The Neon integration had given that
  branch's Preview a database of its own, branched from production: a full copy of readers'
  documents, passages, accounts and conversations, which lasted as long as the branch. An account
  deleted in production would have lived on in it, against the deletion the privacy page promises.
  Nothing in the repository showed it: the integration copies whichever branch Neon marks as the
  project's default.

- **Fix**: the integration is gone, and every Preview uses `preview/develop`. It and `dev` began as
  branches of production, and both were checked: each holds only my test accounts. A copy
  of production is made by hand for a named purpose and deleted after it (ADR 063). The smoke
  branch's copy went with its branch.

- **Lesson**: **a platform default is a data flow nobody reviewed.** Every line of the privacy page
  was true of the code, and the copy came from a setting outside it. The smoke test found it only
  because the copy happened to be one migration behind. A list of where data lives has to include
  what the platform does on its own.

## An ADR that contradicted an older one, 13 November 2026

- **Issue**: ADR 063 recorded that every Preview reads `preview/develop` and that local development
  reads `dev`. ADR 006, unamended, still said Preview points at `dev`, and production at a Neon
  branch named `main`. The review of ADR 063 checked each of its claims against Neon and Vercel,
  and searched no other decision for the facts it changed. A backlog entry was stale the same way:
  it priced leaving Vercel by the preview deploys per pull request this workflow reviews on, and
  Vercel builds production alone, so no pull request gets one.

- **Fix**: ADR 006 is amended to name the branches ADR 063 settled and to record that a Preview is
  deployed by hand; the backlog entry says what that changes.

- **Lesson**: **a decision that changes a fact supersedes every earlier statement of it.** Checking
  a new record's claims proves the new record. Finding the old ones that now disagree takes a search
  for the fact itself, here `dev` and "Preview" across `docs/decisions/`, not for the new record's
  number.

## A deletion the database host could still undo, 13 November 2026

- **Issue**: the privacy page promised account deletion "with no soft-delete and no recovery
  window". The application keeps no such window, but Neon keeps six hours of history on the
  production branch, and for six hours a restore from it would bring the deleted rows back. With
  readers' documents in production, that was a false statement about their data, resting on a
  setting the repository cannot show.

- **Fix**: the privacy page and the terms say "no undo", which is what the application offers, and
  the privacy page states the six hours and what they are for. Its header comment names this as the
  one claim the repository cannot check, and a snapshot as what would break it.

- **Lesson**: **"deleted" is a claim about every copy, and a host's restore window is a copy.**
  Point-in-time history is a backup by another name, and its length is the honest answer to "when
  is it gone?".

## A policy changed under an old date, 13 November 2026

- **Issue**: #526 rewrote what the privacy page and the terms say about guests and demo questions,
  and moved neither page's "Last updated" line: the privacy page kept 14 September, the terms 5
  August. A reader comparing dates would conclude nothing had changed. Found while correcting the
  deletion sentence above.

- **Fix**: both dates move with that correction.

- **Lesson**: **a policy's date is part of what it claims.** A change of substance that leaves the
  date says nothing changed. `git log -G` on the date line, against `git log` on the file, finds the
  gap; `git log -S` cannot, because it counts occurrences, and a date edited in place leaves the
  count where it was.

## A slowdown blamed on load, measured against another day, 15 November 2026

- **Issue**: a TTFT run from a saturated machine read 608 ms and 1.17 s, and the explanation given
  was the load: about 210 ms on both figures, against a run of 397 ms and 0.95 s described as made
  that morning. It was two days old. The idle re-run on the same day read 529 ms and 1.09 s, so the
  load accounted for about 80 ms, and the rest was the same release on a different day.

- **Fix**: the discard stands, because its rule was fixed before the re-run. Nothing published
  blames a number on the load; the README states the spread between days instead.

- **Lesson**: **a comparison across days measures the days too.** A confound is sized against a run
  made under the same conditions without it, here the re-run, not against the nearest number at
  hand.

## A measurement taken beside the project's own test suite, 17 November 2026

- **Issue**: the first TTFT run for the 1.13.0 column read 608 ms and 1.17 s on a machine reported
  as saturated, and was discarded without anyone asking what had saturated it. I asked. The
  session's log showed the full unit suite with coverage, then a typecheck, running on the same
  machine through the run's last minute and a half, started by the tooling after it had asked me
  for the run.

- **Fix**: the discard stands, and so does the idle re-run that replaced it. The README now says
  what saturated the machine, and the tooling runs nothing heavy while a measurement is out.

- **Lesson**: **a timing from a machine times everything on that machine, the tooling included.**
  Asking for a measurement means stopping one's own work until the result is back, and a run
  discarded as "saturated" is owed the question of what saturated it.

## A failed run that charged nothing for what it had spent, 23 November 2026

- **Issue**: a document whose embedding failed partway was charged nothing for the batches it had
  already embedded. The helper kept its running total in a local variable and returned it at the
  end, so a later batch's throw took the total with it, and the upload and retry routes both
  charged 0. Two comments promised the opposite. The test named for the case, "keeps chunks
  already embedded when the provider fails partway", used a one-passage fixture, so its failing
  embedder was never called a second time, and its assertion accepted `ready` or `failed`. The
  tooling found it while reviewing the change that records why a document failed, and proved it
  with a probe: 64 tokens spent, 0 charged. It had been so since 0.7.0, the first release to
  charge ingestion's tokens.

- **Fix**: fixed at once rather than parked. Each batch reports its tokens to the caller as it is
  spent, before its vectors are written, so the count survives the throw. The test now embeds a
  hundred one-word passages, fails on the second batch, and pins both the kept vectors and the 64
  tokens; a second test does the same for a retry. Both fail against the old code.

- **Lesson**: **an assertion that accepts either outcome is a test admitting it never reached its
  case.** `["ready", "failed"]` said so for four months, while two comments in the code promised the
  behavior it never exercised.

## A plan that retired a field before its replacement existed, 23 November 2026

- **Issue**: the plan for 1.14.0 had the server stop sending a failed document's message one commit
  before the list could say anything else. The list's type, the component and three of its tests
  read that field, so the first commit would have deleted the failure line and the second put a
  sentence back. Between the two, `develop` would have shown a failed document with nothing but its
  badge and a Retry. The tooling noticed when that commit would not compile without touching the
  component.

- **Fix**: I reordered the two commits as expand, then contract. The list first gains the reason
  and the retry flag beside the message, and the component moves to them, with a test per reason;
  only then does the server stop sending the message. Every commit is green, and `develop` never
  shows less than it did.

- **Lesson**: **an API field retires the way a column does: add the replacement, move every reader,
  then remove it.** The migrations already worked that way; the plan applied the order to the
  database and not to its own JSON.

## Two falsifiers that could not fail, 24 November 2026

- **Issue**: two tests written to fail before a change passed against the code they were meant to
  catch. The end-to-end check for a scanned PDF looked for "needs OCR", which the old exception text
  also contained, so only its Retry assertion could tell the versions apart. The test that a failed
  retry's message survives a poll asserted straight after advancing the clock, before the poll's
  response had rendered, so it passed while the poll was still about to erase the message. The
  tooling wrote both, and ran each against the old code before changing anything, which is what
  showed it.

- **Fix**: the scan test now looks for wording only the new sentence has. The poll test makes the
  poll change something visible, a progress count, waits for that, and only then checks the
  message. Both now fail against the old code for the reason they name.

- **Lesson**: **a test written to fail first is not a falsifier until it has been seen failing.** A
  passing run against the old code is not a green light; it means the test is not looking where the
  change is.

## A copy test that passed because of where the pointer stopped, 24 November 2026

- **Issue**: moving the demo's chat above its documents failed an end-to-end test that never
  touched layout: "copies the answer with a list of what each marker was" timed out on the Copy
  button. Copy is hidden with `pointer-events-none` until its turn is hovered or focused, and the
  test never hovered. It had passed because the pointer, left on "Send", happened to sit over the
  answer once it arrived; with the chat at the top of the page, it no longer did.

- **Fix**: the test hovers the answer's citation chip before clicking Copy, as a mouse reader does
  and as the delete-turn tests already did.

- **Lesson**: **a test can depend on state nobody set.** Where the pointer rests is state, and an
  unrelated layout change is what reveals a test leaning on it.

## A guard only the type checker needed, 24 November 2026

- **Issue**: the fix that let a citation chip survive the sanitizer's prefix checked
  `href === undefined || prefix === undefined`. Mutation testing replaced the first half with
  `false` and no test noticed: when `href` was missing, `href?.startsWith` had already left
  `prefix` undefined, so that half never decided anything. It was there to narrow `href` for
  TypeScript.

- **Fix**: `href` is checked first, on its own, and the prefix search no longer needs optional
  chaining. Each condition now has a case only it handles, and both mutants fail tests.

- **Lesson**: **a condition written for the type checker can be dead at runtime.** Mutation testing
  finds it where coverage cannot, since the line runs either way.

## A 404 that meant two things, 27 November 2026

- **Issue**: a failed delete or retry was meant to say so, and after a session ended neither did.
  Every document route answers a caller it cannot authorize with 404 "Workspace not found.", on
  purpose, so a workspace id cannot be probed. The delete handler read every 404 as a delete done
  elsewhere and only refreshed; the refresh was refused the same way and said it "could not reach
  the server". Retry showed the reader "Workspace not found." about the workspace in front of them.
  The release review found it by signing out in another tab.

- **Fix**: a 404 counts as a delete done elsewhere only when the refresh confirms the document is
  gone. Otherwise the notice says to reload the page, and to sign in again if the session ended. A
  retry refused with 404 says the same, and a refused poll says to reload rather than claiming the
  server could not be reached.

- **Lesson**: **a status a route sends on purpose for two reasons cannot be read as one.** The 404
  that hides whether a workspace exists is the 404 a deleted document gets, so the client has to ask
  a second question before it decides which happened.

## A zero shown in thousands, 27 November 2026

- **Issue**: giving both usage figures the limit's unit turned a new account's empty storage into
  "0.0k of 500k", beside two rows reading "0", and anything under 50 characters read "0.0k" as well.
  The only test was 211 becoming "0.2k".

- **Fix**: zero reads "0 of 500k", and a figure under 50 characters reads "<0.1k".

- **Lesson**: **a format change is tested at its edges, and zero is the first.** Every new account
  meets it before any other value.

## A footer jump blamed on a slow session, 29 November 2026

- **Issue**: measuring the 1.14.1 landing frames, two of twenty mobile Lighthouse runs scored CLS
  0.44, both from the footer. The backlog and ADR 057's amendment explained it as a slow session:
  the landing page awaits one behind `app/(marketing)/loading.tsx`, so on a slow response the
  skeleton would paint and a phone's first screen would show the footer under it. Two runs, one of
  them a cold start, made a plausible story. The release review fetched the page instead: five
  responses from a warm local server, each under 20 ms, and every one carries the skeleton and the
  footer, with the page in a hidden block that React's `$RC(` script swaps in at the end. The jump
  is paint timing, at any session speed, and desktops shift as often as phones: with the CPU slowed
  4×, 7 of 15 loads at 1280×900 and at 1024×768.

- **Fix**: the skeleton is at least a screen tall (`min-h-dvh`), so the footer starts below the
  first screen and the swap moves nothing a reader sees: 0 of 15 at each size in the review's
  comparison, and 0 of 15 again here with the CPU slowed 6×, against 4 and 5 before. The backlog and
  the ADR now say what the response says.

- **Lesson**: **read the bytes before explaining the timing.** One request would have shown the
  skeleton in a response that took 20 ms, and the slow-session story could not have survived it.

## A claim the panel showed and did not say, 3 December 2026

- **Issue**: 1.14.0 put the sentence a citation came from at the top of the source panel, as a
  blockquote under "Cited as [1] · page 2". The release review found that a screen reader hears the
  line when the panel opens, but not the sentence: Radix describes a dialog by its `Description`,
  and the blockquote sat outside it. Starting the fix, the tooling read the panel's
  `aria-describedby={undefined}`, there since its first commit, as removing the description, and
  concluded the dialog had none, which the review contradicted. Radix Dialog 1.3.1's source settled
  it: the content is described by the ids it is passed, then its `Description`'s, so the prop
  removes nothing.

- **Fix**: the panel owns both ids. The line is a plain paragraph with the same classes, and the
  dialog is described by it, then the sentence. The obvious fix, passing only the sentence's id,
  announces "Expenses are paid in 30 days. Cited as [1] · page 3", since Radix lists its own id
  last. A unit test and the E2E citation flow in Chromium pin the order, and both failed on the old
  panel.

- **Lesson**: **an opt-out is checked in the installed library, not read from its name.** This one
  had stopped doing anything, and the code still read as if it did.

## A rule that declined a heuristic its misses support, 4 December 2026

- **Issue**: ADR 065 judged the closest sentence by whether it overlapped the question's golden
  quote, for every claim that cited the answering passage. The paid run declined the bold highlight
  at 83% against a 90% bar. Read one by one, each of the 15 misses was a claim about another fact
  in that passage, and the sentence picked was the one carrying it, or one of the two it joined.
  The quote marks the answer; the pairs covered every claim.

- **Fix**: the decision stands, because the rule was fixed before the run so that a reading of its
  misses could not move it. ADR 065 records the misses beside the verdict, and the backlog names the
  way back: a quote per claim, with a rule committed before its run.

- **Lesson**: **a yardstick judges only the unit it was written for.** A golden quote per question
  can grade the one claim that answers the question, and nothing else the answer says.

## A figure read out of a fault code, 4 December 2026

- **Issue**: the support run counted six figures as missing, and each was a digit run `figuresIn`
  had cut out of a code: "04" from E04, "16" from M16, "07" from E07. `heldBy`'s edges rightly
  refuse a match inside a word, so a passage saying E07 could never hold "07". The unit test showed
  the same defect at the other edge and asserted it: "3.5" out of "3.5k", the extractor's output
  written down as the requirement. The first write-up of the run then called the six held, which
  the report cannot show for E04, whose claim states no other figure.

- **Fix**: `figuresIn` reads the whole word that holds a digit (E04, M16, 3.5k), the edges `bounded`
  reads in the passage, with a test at each edge. ADR 065 and the README now say the six show
  nothing either way, and `eval/support.md` stays as it was run.

- **Lesson**: **an extractor and the matcher it feeds share one definition of a word's edge**, and
  a test's expected value comes from that definition, not from the output.

## A table quoted whole for one row's citation, 6 December 2026

- **Issue**: 1.15.0 joins a line to the next unless the next opens a list item or a heading, or the
  line is a heading, so a sentence the page shows as one is not quoted in half. A table row starts
  with `|` and a quoted line with `>`, neither was on that list, and a table has no full stop: a
  marker in any row quoted every row, with the sentence before the table. On 1.14.2 each row was
  its own claim. The release review found it by probing eleven answer shapes on both branches; none
  of the 67 tests had a table or a quote.

- **Fix**: a quoted line or a table row keeps its breaks on both sides. The review's two tests
  failed first, and each row, and each quoted line, is its own claim again.

- **Lesson**: **a rule that joins lines needs a test for each kind of line that must not join.**
  The list had headings and list items; markdown has tables and quotes too.

## A legend the panel scrolled away, 9 December 2026

- **Issue**: 1.16.0 sets the sentence closest to a claim in bold, and ADR 066 ships it because a
  legend calls it a guess. The legend rendered at the top of the source text, and the panel
  centers the bold, so on opening the legend was already scrolled out of view: 12 of 12 opens in
  the release review, on a desktop and a phone, in both palettes. The E2E asserted `toBeVisible()`,
  which checks CSS rather than the viewport, and its passage opens the handbook, where nothing
  scrolls.

- **Fix**: the legend renders outside the scrolling region, between the panel's header and the
  text, and the bold's screen-reader label reads "Closest sentence, a guess:". A new E2E opens a
  starter question's citation, 578 px down the handbook, and asserts the bold and the legend
  `toBeInViewport()`; on the 1.16.0 build the legend's viewport ratio was 0. A component test keeps
  the legend out of the region.

- **Lesson**: **"visible" in a test means rendered, not in front of the reader.** Text that has to
  accompany a scrolled-to element needs a viewport assertion, in a case that actually scrolls. The
  test had neither, so it passed on the defect it existed to catch.

## A parked break the bold put in front of readers, 9 December 2026

- **Issue**: the backlog parked the break the unwrap keeps before a line that opens with a digit
  until "a reader trips over one". 1.16.0's bold made the trip routine: it stopped at the break,
  one line short of "5 bar" in the press manual, and bolded the demo handbook's hotel cap and
  payroll cut-off from the figure on, without their subject. ADR 066's run had recorded the E07
  case as its one miss; the release review asked whether the trigger had fired.

- **Fix**: `closestSentence` segments a copy in which such a break is a space, one character for
  one, so the panel's text and the offsets are unchanged. A heading, or a line of under five words,
  keeps its break, and a list item is never joined. A golden test pins the three breaks it joins
  across the handbook and the fixtures, and the run's four missed claims, re-picked offline, now
  hold "5 bar".

- **Lesson**: **a parked limitation's trigger is written for the features of its day.** "If a
  reader trips over one" was about how the text displays; a feature that reads the same text for a
  new purpose can fire it on every view, so a release's new readers of old text are a reason to
  re-read the parked entries about that text.

## A count that missed the claims most likely to get an arbitrary bold, 9 December 2026

- **Issue**: ADR 066 counted common-word picks only among its two yardsticks' pairs, so the report
  read "0 answer, 0 figure". A claim that neither states the answer nor carries a figure forms no
  pair, so it was counted nowhere, and its bold is the likeliest to rest on nothing. Found by the
  1.16.0 release review, which cited the E2E's fake reply as one such claim, "as its comment says".

- **Fix**: the support module returns a bold for every cited passage, judged or not, and
  `judgedByNeither` names a claim with no pair in either yardstick; the report counts both per
  setting. The `--fake` run, whose reply states no answer and no figure, reads 66 of 66 claims
  judged by neither. Running the flag on the E2E's bold then showed the comment wrong: it rests on
  "this", which one sentence holds, so ADR 066's flag does not call it common. The comment now says
  what it is, and ADR 066 and the backlog record the flag's gap.

- **Lesson**: **a label taken from a definition is a measurement until someone computes it.** The
  comment named its bold by ADR 066's term without running ADR 066's check, and the review cited
  the comment as evidence. The count added for the review's finding was what tested it.

## A mirror the picker's change left behind, 10 December 2026

- **Issue**: 1.16.1's `closestSentence` segments a passage with its figure breaks joined. The
  support harness's common-word check exists to count over the same sentences, and its comment
  said so, but it kept segmenting the raw passage. Only the three joined passages differ, so no
  result moved. Found by the 1.16.1 release review.

- **Fix**: the check segments `joinFigureBreaks(shown)`. A test pins a passage where the two
  readings disagree: cut at "…capped at" / "£180 per night", "per" is in two sentences of three and
  reads as common; joined, as the picker reads it, it is in one of two.

- **Lesson**: **a comment that says two things agree is a coupling, and changing one side means
  searching for the other.** The comment named `closestSentence`, so a search for that name, made
  when its segmentation changed, would have found it.

## A guard that counted spaces, 10 December 2026

- **Issue**: 1.16.1's `joinFigureBreaks` keeps a break after a line of under five words, which
  stands in for a heading, and it counted the words with `line.split(" ")`. A leading or doubled
  space adds an empty string, so an indented or double-spaced four-word line passed as five. No line
  in today's documents does that. Found by the 1.16.1 release review.

- **Fix**: `line.trim().split(/\s+/)`. Two rows, an indented four-word line and one with a doubled
  space, failed first, and the golden test over the handbook and the fixtures passed unchanged, so
  no bold on the demo moves.

- **Lesson**: **the guard was written to dodge a mutant, not to count words.** `trim()` looked like
  a mutant no test could kill, since no line today starts with a space; the answer was a test with a
  line that does. A mutant without a killing test is usually a missing case, not a reason to bend
  the code around it.

## A heading check that read a different line from its neighbor, 11 December 2026

- **Issue**: #611 trimmed a line before counting its words, but `joinFigureBreaks` still asked the
  untrimmed line whether it opens a markdown heading. CommonMark allows up to three spaces before a
  heading's `#`, so an indented heading of five words or more, followed by a line that opens with a
  figure, would have been joined. No text today has one. Found by the 1.16.2 release review.

- **Fix**: the line is trimmed once, where it is sliced, and both checks read the trimmed line. A
  row with a heading indented by three spaces failed first, and the golden test passed unchanged.

- **Lesson**: **two checks on the same input should read the same input.** #611's trim lived inside
  the word count's own expression, which left its neighbor reading the raw line; normalizing once,
  before either check, keeps them from drifting apart.

## A page the sitemap never learned about, 13 December 2026

- **Issue**: `app/sitemap.ts` lists everything a stranger can read without an account, and
  `app/robots.test.ts` pins that list. `/contact` arrived three weeks after both (#321, 6
  September), linked from every footer, and joined neither, so for three months the sitemap left
  out a public page. Found by the live check of production on 13 December.

- **Fix**: `/contact` in `PUBLIC_PATHS`, and in place of the pinned list, a test that reads every
  page the app routes and requires each to be listed or named as not listed, with nothing else in
  the sitemap. With `/contact` removed, it fails.

- **Lesson**: **a pinned list pins what it was given, not what it describes.** The test compared
  the sitemap with a copy of itself, so a page added later passed both. Deriving the expectation
  from the routes is what makes a new page fail until it is listed.

## A favicon the proxy expected and nothing served, 14 December 2026

- **Issue**: the proxy's matcher has excluded `favicon.ico` since it was written, as Next's examples
  do, but no such file existed. Pages declare `/icon.png`, so browsers never noticed, and the bare
  `/favicon.ico`, which some crawlers and feed readers ask for anyway, fell through to the HTML 404
  page. Found by the live check of production on 13 December.

- **Fix**: a `public/favicon.ico`, rendered by `pnpm brand:icons` from the same `mark.svg` as the
  other icons, at 16, 32 and 48 px, each a PNG inside the `.ico`. A smoke test that `/favicon.ico`
  answers 200 with an image failed first, and the maintenance spec checks it still serves while the
  site is held down, as the other icons do.

- **Lesson**: **an exclusion in a matcher is not an asset.** The matcher read as if the path were
  served; only a request to it said otherwise.

## A static file that turned out to be a declaration, 14 December 2026

- **Issue**: the first fix above put the favicon in `app/`. In the App Router that is a metadata
  file convention, not a static file: Next declared it first in every page's head, and Chromium's
  tab switched from `icon.png` to it. It was also made once by a throwaway script, so the next
  `pnpm brand:icons` would have left Chromium's tabs on the old mark. Found by the 1.16.3 release
  review, which loaded a page behind a logging proxy and saw the tab fetch the `.ico`.

- **Fix**: the file moved to `public/`, which serves it at the bare path without declaring it, and
  `brand:icons` renders it with the other icons. A smoke test that the head declares only
  `icon.png` failed first, with two icons declared.

- **Lesson**: **in the App Router, where a file lives is part of what it does.**
  `public/favicon.ico` is a file; `app/favicon.ico` is a declaration in every page. And an asset
  made by a throwaway script is one no regeneration will reach.

## A route test that read one folder, 14 December 2026

- **Issue**: #618's second sitemap test read only `app/(marketing)`, yet its note said deriving the
  expectation from the routes makes a new page fail until it is listed. `/local` already lives in
  `app/(app)`, so a public page added there passed, and a page deleted with its sitemap entry left
  behind passed too. It also matched any file ending in `page.tsx`. Found by the 1.16.3 release
  review, which added a page and deleted one in a scratch copy and watched all eight tests pass.

- **Fix**: one test walks every `page.tsx` under `app/`, by its exact name, drops route groups and
  private folders, and requires every route to be in the sitemap or named as not listed, with
  nothing else in the sitemap. A page added outside `(marketing)` and a stale `/terms` entry both
  fail it now; a `landing-page.tsx` in a private folder does not.

- **Lesson**: **a guard's claim needs the same falsification as the code it guards.** The note
  described what the test was for, not what it read; adding a page in another folder was the
  experiment that showed the difference.

## A rule no check enforced, 14 December 2026

- **Issue**: ADR 067 decided that tab titles carry no user content, a rule about code not yet
  written, and nothing would stop the next page from computing its title. The CI workflow's own
  comment says "a bar no job checks is documentation". Found by the 1.16.3 release review.

- **Fix**: `app/tab-titles.test.ts` fails if a page computes its metadata, a script sets
  `document.title`, or a component renders a `<title>`, which React 19 hoists into the head. Each
  pattern, planted in a probe file, failed its test.

- **Lesson**: **a decision about future code needs a check, or it is a wish.** The ADR records why;
  the test is what the next change meets first.

## A panel that outlived its document, 18 December 2026

- **Issue**: deleting a document while its citation was open left the panel showing its text, and
  clicking the citation again changed nothing until the panel was closed. `remove()` in the shell
  refreshed the document list and never told the panel, and the panel's body is keyed by document,
  so the same document never fetched again. The server was right all along: opened again, the
  panel said the document was deleted. I found it in my live check of 1.16.4, deleting the PDF I had
  uploaded to try unpdf 3.1.0.

- **Fix**: once a delete is confirmed, the shell adds the document to the ones deleted on the page,
  and the panel shows the deleted state for them without asking the server again. A 404 the list
  cannot confirm, as when the session has ended, marks nothing. Three shell tests, each failing on
  its own mutant: the open document deleted, another document deleted, a delete left unconfirmed.

- **Lesson**: **a view that keeps what it loaded has to hear about every delete, not only the list
  that shows it.** The panel was right about any document it had not loaded yet, which is why no
  test noticed: none deleted a document while its text was on screen.

## A deletion that kept its own copies, 22 December 2026

- **Issue**: the privacy page says that deleting a document removes its text, its passages and their
  embeddings. Every answer is saved with the text of each passage retrieved for it, and no cascade
  reaches those copies. One question about a document of eight passages, answered with a single
  citation, left all eight in the conversation after the delete. Found by the review of 1.16.5's
  panel fix, which asked what else still held a deleted document.

- **Fix**: ADR 068. Deleting a document empties its passages in saved answers, in the same
  transaction, and an answer saved after the delete looks again before it stores any. The first
  version deadlocked when three documents were deleted at once, so every writer now locks documents,
  conversations and messages in one order. The check that fails stuck uploads follows no order, and
  skips a document that is held.

- **Lesson**: **a snapshot is a second copy, and a deletion has to know about it.** The cascade
  tests proved that everything keyed to the document went. The copies were inside a JSON column,
  keyed to nothing, and the comment on that column called them a feature.

## One status code for two facts, 22 December 2026

- **Issue**: the document routes answer 404 for a document that is gone, and `authorizeWorkspace`
  answers 404 for a reader who may not see the workspace, so as not to say that it exists. The
  source panel read both as a delete. A reader whose session had ended was told that a document
  still in the database had been deleted.

- **Fix**: the routes' own 404 carries a reason code, and only that one means deleted. Any other
  says that the document can't be opened right now, and what to do. Two integration tests per route,
  one signed in and one signed out.

- **Lesson**: **when two causes share a status code, the body has to tell them apart.** The shell
  knew that they were alike and asked the document list, with a comment saying so. The loader, one
  file away, did not.

## Three views of one list, 22 December 2026

- **Issue**: the document list, the chat and the open panel each learned of a delete in their own
  way. After a delete whose list refresh failed, the panel said deleted while the row said Ready and
  the chat still counted it. A document deleted in another tab left the list and stayed in the
  panel, or the other way round. A delete whose reply was lost was reported as "nothing was
  deleted".

- **Fix**: `known-documents.ts` holds what the page knows, the last list and the confirmed deletes,
  and all three read it. A lost reply asks the list before it claims anything, an older list never
  replaces a newer one, and the panel and Retry report a document they find gone.

- **Lesson**: **a fact shown in three places needs one place that knows it.** 1.16.5 had told the
  panel about deletes and stopped there. Each view was right about what it had been told.

## Refreshing at the moment it hurts, 22 December 2026

- **Issue**: a delete or an upload changed the page's own copy of the document list and never told
  Next, so Back restored the list from before the change. ADR 041 had the rule already: whatever
  changes what the layout queries has to invalidate it.

- **Fix**: my first version refreshed at once, and its review broke it twice. `/w/<id>` opens the
  newest conversation, so a refresh could replace the one on screen, with the reader's draft. And a
  refresh that cannot be fetched is replaced by a full page load, so losing the connection just
  after a delete lost the page. It now refreshes when the reader leaves, which is the only time
  anybody could see the old list.

- **Lesson**: **ask when stale data can be seen, not only that it is stale.** Refreshing at once was
  right about the data and wrong about the reader.

## A refresh that took the question with it, 22 December 2026

- **Issue**: the chat route stores a conversation before it answers. When a workspace's first answer
  failed, the page refreshed all the same, found that empty conversation, opened it as a new panel,
  and the question went with its error and its Retry. Offline, the failed refresh replaced the whole
  page with the browser's error page. Found in a browser while testing another fix.

- **Fix**: only a finished answer refreshes the page at once. My first version stopped there, and
  its review left the page while an answer was streaming: that ends the turn too, the route stores
  the answer all the same, and Back showed the conversation without it. A turn cut short now
  refreshes the page when the reader leaves, which also brings back an answer they stopped. Back had
  never shown that one.

- **Lesson**: **a turn ends in four ways, and "after every turn" was written for one.** Finished,
  failed, stopped, left: the old comment called the refresh safe, which was true of the first. My
  first fix called it wrong for the rest, which was true of the second.

## A panel that outlived its answer, 22 December 2026

- **Issue**: the source panel stayed open after the exchange it was opened from had been deleted, or
  its question edited, and went on quoting the sentence of an answer that was gone. After an edit
  the new answer's chip could even look pressed, because it cited the same passage.

- **Fix**: an open citation remembers its question and its conversation, and closes with them. The
  question, not the answer: an answer gets a new id once it is stored, while the question's is
  minted in the browser and kept.

- **Lesson**: **tie a view to the id that survives.** Keyed on the answer, the fix would have passed
  every test with stored messages and failed for the answer just given.

## Sentences about things that were not there, 22 December 2026

- **Issue**: the source panel wrote its sentences for the usual case and showed them in every case.
  A document that failed to load said that "the passage the answer quoted is below" with nothing
  below it. A deleted one kept "The full text, as it was extracted" above "This document has been
  deleted". A failed load could not be tried again without closing the panel.

- **Fix**: each sentence appears only with what it describes, a failed load has a Try again button,
  and the saved passage keeps its line breaks. The load state moved up to where the header can read
  it, stored with the document and the attempt it belongs to, so a late answer cannot show under
  another document.

- **Lesson**: **a sentence in the interface is a claim, and needs the same condition as the thing it
  describes.** Rendering the two apart is how they come to disagree.

## Focus went back to a trigger that did not exist, 22 December 2026

- **Issue**: closing the source panel left the keyboard on the page's body, and so did deleting a
  document, whether it worked or not. The panel's comment said that Radix restores focus. It does,
  to a `DialogTrigger`, and this panel has none. The Delete button was disabled while its request
  ran, so the dialog could not give focus back to it. Nothing announced a delete that worked.

- **Fix**: the panel notes what had focus when it was opened and returns there. The button is
  `aria-disabled` instead, a row that goes hands its focus to the Documents heading, and a status
  line says what was deleted. The review of the first version found that it moved focus for a reader
  who had clicked into text meanwhile, since nothing has focus then either. It now asks before the
  row goes as well as after.

- **Lesson**: **a comment about what a library does is a claim to test.** This one was right about
  the library and wrong about this component, and axe has no rule for where focus goes.

## A rollback that undid more than its own change, 22 December 2026

- **Issue**: deleting an exchange or editing a question hid it at once and, if the server refused,
  restored the transcript from a copy taken before the request. The composer works meanwhile, so a
  question asked in between was removed with its answer. If that answer was still streaming, it came
  back without its question.

- **Fix**: the rows are hidden, not removed, so a refusal has nothing to restore, and two deletes
  that both fail come back in their places. Hidden rows are left out of what is sent to the model:
  the first version sent them, and its review caught an exchange going out again just after it was
  deleted.

- **Lesson**: **an optimistic update should be undone, not overwritten with the past.** A snapshot
  restores everything that has happened since to what it was.

## The page whose test nobody wrote, 22 December 2026

- **Issue**: `/local` needs the Content Security Policy that its own response carries, so every link
  to it is a plain `<a>` (ADR 028). The contact page used `<Link>` from the day it was written, 6
  September, and local mode opened from there could not run: the browser refused WebAssembly. The
  footer, the landing page and the privacy page each have an end-to-end test for this. The contact
  page had none.

- **Fix**: an anchor, and one test that reads every file under `app` and `components` and fails on
  any way into `/local` that is not one.

- **Lesson**: **a rule about every page needs a test that finds the pages.** Three tests that each
  name one are a list somebody has to remember to extend.

## The helper existed, and the header did not use it, 22 December 2026

- **Issue**: `GET /w` creates a workspace, and Next prefetches the links it sees. The header links
  to `/w` for a signed-in reader who has no workspace, so rendering any page created one without a
  click. `prefetchFor` was written for this after the third time it happened, and the landing page
  uses it. The header's link did not.

- **Fix**: the header's link asks `prefetchFor`. Checked in a production build: one request and one
  new workspace per page load before, none after.

- **Lesson**: **a helper protects the callers that know about it.** The fourth instance was in the
  component most pages share.

## One conversation taken for two, 22 December 2026

- **Issue**: a workspace's first question is asked before any conversation exists, and the chat
  panel was keyed by the conversation's id. When the first answer ended, the page refreshed, the id
  arrived, and React replaced the panel with a new one. What the reader had typed meanwhile was
  gone, a second question sent at once was cut off, and the composer lost the keyboard. Every new
  reader's first answer did this. Found by the review of the fix for a first answer that fails.

- **Fix**: the key changes for another conversation, and no longer when this one gets its id. The
  page knows its own by its questions, which are stored under the ids the browser gave them.

- **Lesson**: **a key says what a thing is, not what is known about it yet.** The tests covered
  switching to another conversation and deleting the last one, which are changes. Going from no id
  to the first is not, and it was the case every reader starts with.

## A state from a render that nobody saw, 22 December 2026

- **Issue**: the first version of that fix kept its state in one `useState`, corrected it while
  rendering and changed it from event handlers. A question sent after React had rendered the
  refresh and before it had committed it was lost: off the screen, out of the composer, its request
  stopped. `useState` can compute a handler's update early, from the state of the last render, and
  that render was the refresh's. Its review typed questions across the end of an answer, on a
  processor slowed to a quarter and beside its server, and lost 3 of 110. Behind a network it was
  rarer, and not gone.

- **Fix**: `useReducer`, which computes an update when it renders. A test holds a refresh between
  rendered and committed, and fails on the `useState` version. My first attempt at that test passed
  on both.

- **Lesson**: **between "arrived" and "not arrived yet" there is "rendered".** I had tested the
  first two. On a slow phone the third can last a tenth of a second.

## A key that was still held down, 22 December 2026

- **Issue**: closing the phone's menu left the keyboard on the page's body: its button opened the
  sheet by hand, and Radix gives focus back only to its own trigger. With the button made the
  trigger, holding Enter on Close a little too long signed the reader out. Focus went back to Menu,
  the repeat opened it again, and the next one pressed Sign out, because Radix starts a dialog on
  its first control and skips links. Pressing Enter twice on Menu had always done that.

- **Fix**: the menu starts on itself, and the first Tab goes to its first link. Found by the review
  of the first fix, which held Enter on everything that closes the menu.

- **Lesson**: **moving focus also moves the key that is still down.** It has to land where Enter
  does no harm.

## The button beside the one I had fixed, 22 December 2026

- **Issue**: Retry on a failed document was disabled while it ran and gone once it had worked, and
  either left the keyboard on the page's body. I had fixed the same two things for Delete, in the
  same row, and not looked at the button beside it.

- **Fix**: it stays focusable while it runs, and its row takes the focus when it goes. My first
  version sent it to the Documents heading, as a delete does. In a browser the next Tab then
  started from the top of the section instead of going on along the row.

- **Lesson**: **when a bug has a shape, look for the shape before closing it.** Going through the
  rest of the app for this one turned up more than ten older places, now in the backlog.

## The promise about logs, and the error that quotes its parameters, 29 December 2026

- **Issue**: a refused question is saved by the route itself, so when that save failed the error left
  the route and Next printed it. Drizzle writes a failed query's parameters into its message, and the
  question was one of them, under a privacy page that says questions are never logged. An answer is
  saved in the SDK's `onFinish`, which drops an error without a word: the answer was gone after a
  reload, and its tokens were never counted. A question holding a NUL character did either, every
  time.

- **Fix**: the save no longer throws. It logs the conversation's id and Postgres's code, and the
  tokens are counted either way. My first version also sent a refusal that was not saved as if it had
  been, which looked kinder than an error. But the page refreshes after a finished turn, so in a
  browser a conversation's first question left the screen 0.2 seconds after its reply, with nothing
  to retry. An unsaved refusal is an error again, as it was before. The same message had a second way
  out: `documents.error` kept its first 500 characters, so a document whose text could not be stored
  left the beginning of that text there. It keeps the code alone now.

- **Lesson**: **an error is data from wherever it was thrown.** Nothing in the route logs a question.
  The query builder does, in a message meant for a developer. And an error that can be retried is
  kinder than a reply that does not last.

## The character that could come back with the answer, 29 December 2026

- **Issue**: Postgres refuses a NUL character in text, and a question can hold one. The first version
  removed it where the question is read, and stopped there. But the model is sent the question as it
  was typed, and the rewrite is told to repeat one that already stands alone. Question, answer and
  rewrite are saved by one insert, so a NUL coming back in either still lost the whole turn.

- **Fix**: the function that saves a turn removes it from everything it writes, whoever wrote it. The
  tests of a failed save had used a NUL to make Postgres refuse, and needed another reason: a
  conversation with no position left, not a mock, because what they check is what a real error says.

- **Lesson**: **clean a value where the rule about it lives.** The rule is the database's, so it
  belongs in the function that writes. Cleaning one source says nothing about the next one.

## The deadlock beside the one that was reported, 29 December 2026

- **Issue**: deleting an account failed when a conversation was created in another tab at that
  moment. One locked the workspace and then the user, the other the reverse. The planned fix locked
  the workspaces just before the user, and its test passed. Raced against uploads whose passages
  were being saved, it still lost 206 deletions of 208, where the old code lost 205. The cascade
  reaches a document uploaded a moment too late after its workspace, and saving that document's
  passages locked the document first. No line of ours said so: the insert's foreign keys did it. The
  backlog even said that an upload does not do it.

- **Fix**: one order for everybody, with the workspace first. The deletion locks its workspaces at
  the start, and an insert that points at a workspace and at something else asks for the workspace
  itself. My first version left the inserts alone and took a weaker lock that a foreign key passes
  through. It still lost 21 of 256: one that had to queue for the row stays behind whoever is ahead
  of it, whatever lock the row has. A review then went through every write on paper. It saw that a
  restored dump turns a first question's foreign keys around, and expected the question to lose. In
  a race the deletion did, 278 times of 848, so the question now asks for its workspace as well. The
  review also found a pair older than this change, a delete while passages are being embedded. A
  race confirmed that one, and it is in the backlog.

- **Lesson**: **a test for the reported deadlock proves one pair.** List every write that takes one
  of the same locks, the ones a foreign key takes included, and race them. A race that loses proves
  that a pair is real, and shows who loses. One that loses nothing proves nothing.

## Advice that led nowhere, 30 December 2026

- **Issue**: the delete-account dialog refreshed the page however its request had ended. After a
  lost reply it said that the account was not deleted, which it could not know. When the delete
  failed, the route had already signed the reader out, so the refresh put the sign-in page over the
  message after 0.2 seconds. The first version of the fix kept the message on screen, and told the
  reader to reload the page to check. A review followed that advice. The sign-in page came up
  whether the account was gone or not, and if it was gone, signing in creates a new one that looks
  the same.

- **Fix**: the route deletes first and signs out last. A failed delete leaves the reader signed in,
  so after a reload the account is on the page or it is gone. A cookie left behind opens nothing,
  because the sessions go with the user. The dialog no longer refreshes, and it cannot be closed
  while its request runs, because the answer would go unseen.

- **Lesson**: **advice in an error message is a claim, and can be tested like one.** Follow it in
  every case that leads to the message. If two outcomes end on the same screen, it is not the words
  that need fixing.

## The page showed one account and deleted another, 30 December 2026

- **Issue**: the route deleted whoever was signed in, and nothing in the request said which account
  the page had shown. Open the page with one account, sign in to another in a second tab, and delete
  in the first: the second account was gone, though nobody had typed "delete" about that one. No test
  of the deletion let the session change under an open page. The review of the dialog's messages
  found it.

- **Fix**: the path names the account, and the route refuses any but the one signed in. The answer is
  the same whether another account has that id or not. My first version still left a way through. A
  theme button, or a link to the page itself, draws the page again in place, for whoever is signed in
  by now. A dialog that was already open took over the new id, and went on to delete that account. A
  second review saw it by reading, and it happened in a browser too. The dialog now belongs to one
  account, and closes when the page turns into another's. The buttons that add a sign-in method have
  the same fault, and are in the backlog.

- **Lesson**: **a session says who is asking, not what they were looking at.** All tabs share one
  cookie, so a page can be older than the session behind it. A request that changes something names
  what the reader confirmed, and the server compares.

## What was left, listed from what was tried, 30 December 2026

- **Issue**: a question and its answer are stored when the answer ends. So an edit of an earlier
  question could not clear one that was still being answered, and a reload brought it back. The fix
  holds editing while the page shows an answer arriving. The backlog entry then named two cases that
  were left, stopping the answer and editing in a second tab: the two I had tried. A review named
  more, because the server also finishes the answer after a reload, a lost connection, or opening
  another conversation. I ran the first two, and the question came back both times.

- **Fix**: the entry now names what the cases share, an answer that the page is not following. The
  review also saw that the new test held an open form only before the answer's first word. It now
  covers the words arriving too.

- **Lesson**: **what a guard leaves open follows from what it reads, not from what somebody tried.**
  This one reads the page's own state, so whatever ends that state without ending the answer gets
  past it.

## The login went to whoever was signed in when the provider answered, 30 December 2026

- **Issue**: "Add GitHub" on an account page that was out of date gave the login to whoever was signed
  in by then. The backlog planned to compare the accounts when the button is pressed. Against a pretend
  GitHub the old code went wrong in four cases, and that check would have caught one. Auth.js picks the
  account when the provider answers, and a minute on GitHub's page is enough for another tab to change
  it.

- **Fix**: the accounts are compared when the answer arrives, just before anything is written. My first
  design remembered who had asked in a cookie, which every other sign-in would have had to delete. A
  review of the design, before there was any code, pointed at OAuth's `state`: the provider sends it
  back with its answer, and nothing stays behind. A second review, of the code, found that the new test
  tried only GitHub. To Auth.js Google is another type of provider, so a version that forgot to compare
  it would have passed. The test now runs every case for both.

- **Lesson**: **a check belongs where the write happens, not where the click happens.** And before
  inventing something that has to be cleaned up, look at what already makes the trip.

## Words that nothing led to, 30 December 2026

- **Issue**: the sixth sign-in link in an hour showed the app's error page: "Something went wrong", and
  "Trying again often works", which was false for up to an hour. The sign-in page had words for exactly
  this, and a browser test checked them. But the test opened `/sign-in?error=AccessDenied` itself, and
  nothing in the app led there: Auth.js throws its own errors back to a server action, instead of
  redirecting. A review of another fix saw it by reading, and pressing the button six times confirmed
  it.

- **Fix**: the action catches that one error and leads to the words. Before there was any code, a review
  of the plan read the words as somebody who has to follow them, and two did not hold. "Wait a little"
  could be an hour. "Or sign in with GitHub or Google" gave a reader who has only ever used email links
  a refusal, or a second and empty account. They now name the hour, and offer the providers to whoever
  has used them before. The new test uses up the allowance, asks through the real Auth.js, and checks
  where that leads.

- **Lesson**: **a test that opens a page by its address proves the page, and not that anything leads
  there.** And words that nobody has reached have never been followed, so follow them once.
