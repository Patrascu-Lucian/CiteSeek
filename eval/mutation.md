# Mutation testing

Run 2026-12-09 by `pnpm test:mutation`, over `lib/rag` and `lib/ai`; the
exclusions are in `stryker.config.mjs`.

**92.37%** of **1433 mutants** detected.

1433 mutants: 1314 killed, 104 survived, 5 without coverage, 6 timed out, 4 ignored or errored.

A mutant is a deliberate change to the code, and a detected one is a change some
test noticed. Coverage says only that a line ran.
