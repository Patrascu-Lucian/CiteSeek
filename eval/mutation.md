# Mutation testing

Run 2026-12-06 by `pnpm test:mutation`, over `lib/rag` and `lib/ai`; the
exclusions are in `stryker.config.mjs`.

**92.22%** of **1405 mutants** detected.

1405 mutants: 1286 killed, 104 survived, 5 without coverage, 6 timed out, 4 ignored or errored.

A mutant is a deliberate change to the code, and a detected one is a change some
test noticed. Coverage says only that a line ran.
