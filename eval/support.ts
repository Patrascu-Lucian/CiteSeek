import { claimAt, markerVerdict, runsIn } from "../lib/ai/citations.ts";
import type { ChatSource } from "../lib/ai/types.ts";
import { isAnswering, overlaps, type Span } from "../lib/rag/eval-metrics.ts";
import { closestSentence, highlightForCitation } from "../lib/rag/highlight.ts";
import { figuresIn, heldBy } from "./scoring.ts";

export type Claim = {
  claim: string;
  figures: string[];
  /** The figures no cited passage carries; empty when all are held. */
  missed: string[];
  /** One per cited passage that holds the answer. */
  closest: { hit: boolean; sentence: string | null }[];
};

export type Question = {
  /** Where the golden quote sits. */
  spans: readonly Span[];
  /** Every stored passage, for `isAnswering`. */
  stored: readonly Span[];
  /** A document's stored text, which the panel unwraps and slices. */
  textOf: (documentId: string) => string;
};

/** Per sentence carrying a linked run: whether the passages it cites carry its
 * figures, and the sentence `closestSentence` picks in each one holding the
 * answer, in the text the panel shows. A declining reply links no marker, so
 * it has none. */
export function claimsOf(
  text: string,
  sources: readonly ChatSource[],
  { spans, stored, textOf }: Question,
): Claim[] {
  if (markerVerdict(text, sources).declined) return [];

  const known = new Set(sources.map((source) => source.marker));
  // One sentence with two runs is held by the passages of both.
  const bySentence = new Map<string, Set<ChatSource>>();
  for (const [run, markers] of runsIn(text).entries()) {
    const claim = claimAt(text, run);
    // A run with an invented marker draws no chip, so no panel opens for it.
    if (claim === null || !markers.every((marker) => known.has(marker))) {
      continue;
    }
    const cited = bySentence.get(claim) ?? new Set<ChatSource>();
    for (const source of sources) {
      if (markers.includes(source.marker)) cited.add(source);
    }
    bySentence.set(claim, cited);
  }

  return [...bySentence].map(([claim, cited]) => {
    const figures = figuresIn(claim);
    const { missed } = heldBy(
      figures,
      [...cited].map((source) => source.quote),
    );
    const closest = [...cited]
      .filter((source) => isAnswering(source, spans, stored))
      .map((source) => {
        const shown = highlightForCitation(
          textOf(source.documentId),
          source,
        ).cited;
        const found = closestSentence(shown, claim);
        if (found === null) return { hit: false, sentence: null };

        const picked = {
          documentId: source.documentId,
          charStart: source.charStart + found.start,
          charEnd: source.charStart + found.end,
        };
        return {
          hit: spans.some((span) => overlaps(picked, span)),
          sentence: shown.slice(found.start, found.end),
        };
      });

    return { claim, figures, missed, closest };
  });
}
