/**
 * Shared so the Node harness and the browser one produce comparable numbers.
 * Two runs scored by two copies of this would differ for reasons that are not
 * the model, which is the whole question those runs exist to answer.
 */

const quoted = (want: string) => want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* Not `includes`: "5%" matched inside "25%". Both edges, because a lookbehind
   alone still read "2000" out of "20000" and "90 kN" out of "90 kNm" — and this
   error only ever inflates. Per edge rather than `\b`: a want ending in "%" has
   no word character to bound. */
const bounded = (want: string) =>
  new RegExp(
    `${/^\w/.test(want) ? "(?<!\\w)" : ""}${quoted(want)}${/\w$/.test(want) ? "(?!\\w)" : ""}`,
    "i",
  );

export const grounds = (answer: string, wants: readonly string[]) =>
  wants.some((want) => bounded(want).test(answer));

/** In range, so a `[9]` against one passage does not count as cited. */
export const cites = (answer: string, sourceCount: number) =>
  [...answer.matchAll(/\[(\d+)\]/g)].some((match) => {
    const marker = Number(match[1]);
    return marker >= 1 && marker <= sourceCount;
  });

/* A whole word holding a digit, with a currency sign before it or a percent sign
   after. Whole, because `bounded` will not find "04" inside "E04", even in a
   passage that says E04. Number words are not figures: "twenty-eight days"
   checks nothing. */
const FIGURE = /[£$€]?\w*\d(?:\w|[.,]\d)*%?/g;

export const figuresIn = (claim: string): string[] => [
  ...new Set(claim.match(FIGURE) ?? []),
];

/** Held when it appears, bounded, in any passage the claim cites. */
export const heldBy = (
  figures: readonly string[],
  passages: readonly string[],
) => {
  const held: string[] = [];
  const missed: string[] = [];
  for (const figure of figures) {
    const found = passages.some((passage) => bounded(figure).test(passage));
    (found ? held : missed).push(figure);
  }
  return { held, missed };
};
