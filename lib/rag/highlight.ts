/**
 * The last link in the chain the offsets exist for:
 * `contentText.slice(charStart, charEnd)` should be exactly the passage that was
 * embedded, quoted and cited. "Should be" is doing work there, which is why this
 * checks rather than assumes.
 */

export type CitationHighlight = {
  before: string;
  cited: string;
  after: string;
  /** False means the document changed underneath the citation, so the offsets now
   * point elsewhere. Highlighting the wrong passage confidently is the worst
   * failure this product can have — precise-looking and wrong. */
  matchesQuote: boolean;
};

/** A PDF breaks lines where the page ran out, and a break before a lowercase word
 * is one of those. One character for one, so every stored offset still holds. */
export function unwrapForDisplay(text: string): string {
  return text.replace(/(?<!\n)\n(?=\p{Ll})/gu, " ");
}

const SENTENCES = new Intl.Segmenter("en", { granularity: "sentence" });
const WORD = /[\p{L}\p{N}]+/gu;

// "…capped at" / "£180 per night", but not "…in this order:" / "1. Fill".
const FIGURE_BREAK = /(?<=[\p{Ll},;:])\n(?=\p{Sc}?\d)(?!\d+[.)]\s)/gu;

/** Reads a kept break that continues a sentence before a figure as a space, one
 * character for one: the segmenter ends a sentence at every break, and
 * `unwrapForDisplay` keeps these because a list item opens the same way. */
export function joinFigureBreaks(text: string): string {
  return text.replace(FIGURE_BREAK, (newline, at: number) => {
    const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    // A heading runs short; a line that broke mid-sentence ran out of width.
    return line.startsWith("#") || line.trim().split(/\s+/).length < 5
      ? newline
      : " ";
  });
}

/** Lowercase words of three letters or more, and any word with a digit in it. */
export function wordsOf(text: string): Set<string> {
  return new Set(
    [...text.toLowerCase().matchAll(WORD)]
      .map(([word]) => word)
      .filter((word) => word.length >= 3 || /\p{N}/u.test(word)),
  );
}

/** The sentence of `cited` sharing the claim's rarest words, as offsets into
 * `cited`. A word that runs through the passage counts for little, which stands
 * in for a stopword list. Null when nothing is shared, or when the sentence is
 * most of the passage and bold would say nothing. */
export function closestSentence(
  cited: string,
  claim: string,
): { start: number; end: number } | null {
  const sentences = [...SENTENCES.segment(joinFigureBreaks(cited))].map(
    ({ segment, index }) => ({
      start: index + segment.length - segment.trimStart().length,
      end: index + segment.trimEnd().length,
      words: wordsOf(segment),
    }),
  );
  const wanted = wordsOf(claim);
  const holding = new Map<string, number>();
  for (const { words } of sentences) {
    for (const word of words) holding.set(word, (holding.get(word) ?? 0) + 1);
  }

  let best: { start: number; end: number } | null = null;
  let bestScore = 0;
  for (const sentence of sentences) {
    const score = [...sentence.words]
      .filter((word) => wanted.has(word))
      .reduce(
        (sum, word) =>
          sum + Math.log(1 + sentences.length / holding.get(word)!),
        0,
      );
    if (score > bestScore) {
      best = { start: sentence.start, end: sentence.end };
      bestScore = score;
    }
  }

  if (best === null || best.end - best.start >= 0.8 * cited.trim().length) {
    return null;
  }
  return best;
}

export function highlightForCitation(
  text: string,
  citation: { charStart: number; charEnd: number; quote: string },
): CitationHighlight {
  // Offsets are UTF-16 code units, matching JavaScript string indexing and
  // Postgres `text` — the same units chunking measured in.
  const start = Math.max(0, Math.min(citation.charStart, text.length));
  const end = Math.max(start, Math.min(citation.charEnd, text.length));

  const display = unwrapForDisplay(text);

  return {
    before: display.slice(0, start),
    cited: display.slice(start, end),
    after: display.slice(end),
    matchesQuote: text.slice(start, end) === citation.quote,
  };
}
