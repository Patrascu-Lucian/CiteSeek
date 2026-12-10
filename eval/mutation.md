# Mutation testing

Run 2026-12-10 by `pnpm test:mutation`, over `lib/rag` and `lib/ai`; the
exclusions are in `stryker.config.mjs`.

**92.38%** of **1435 mutants** detected.

1435 mutants: 1316 killed, 104 survived, 5 without coverage, 6 timed out, 4 ignored or errored.

A mutant is a deliberate change to the code, and a detected one is a change some
test noticed. Coverage says only that a line ran.
