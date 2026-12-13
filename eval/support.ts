import { claimAt, markerVerdict, runsIn } from "../lib/ai/citations.ts";
import type { ChatSource } from "../lib/ai/types.ts";
import { isAnswering, overlaps, type Span } from "../lib/rag/eval-metrics.ts";
import {
  closestSentence,
  highlightForCitation,
  joinFigureBreaks,
  wordsOf,
} from "../lib/rag/highlight.ts";
import { figuresIn, grounds, heldBy } from "./scoring.ts";

// Segmented as `closestSentence` reads a passage, figure breaks joined, so the
// counts agree.
const SENTENCES = new Intl.Segmenter("en", { granularity: "sentence" });

export type Bold = {
  sentence: string | null;
  /** Every word it shares with the claim is held by most of the passage's
   * sentences (ADR 066). */
  commonWord: boolean;
};

export type Pick = Bold & { hit: boolean };

export type Claim = {
  claim: string;
  figures: string[];
  /** The figures no cited passage carries; empty when all are held. */
  missed: string[];
  statesTheAnswer: boolean;
  /** One per cited passage that holds the answer: a hit is on the golden quote. */
  closest: Pick[];
  /** One per cited passage carrying a figure of the claim: a hit holds one. */
  figurePicks: Pick[];
  /** One per cited passage: what the panel sets in bold, judged or not. */
  bolds: Bold[];
};

export type Question = {
  /** Where the golden quote sits. */
  spans: readonly Span[];
  /** Every stored passage, for `isAnswering`. */
  stored: readonly Span[];
  /** A document's stored text, which the panel unwraps and slices. */
  textOf: (documentId: string) => string;
  answerContains: readonly string[];
};

const NO_BOLD: Bold = { sentence: null, commonWord: false };

function isCommonWord(shown: string, sentence: string, claim: string) {
  const held = [...SENTENCES.segment(joinFigureBreaks(shown))].map(
    ({ segment }) => wordsOf(segment),
  );
  const wanted = wordsOf(claim);
  return [...wordsOf(sentence)]
    .filter((word) => wanted.has(word))
    .every(
      (word) =>
        2 * held.filter((words) => words.has(word)).length > held.length,
    );
}

/** Per sentence carrying a linked run: whether the passages it cites carry its
 * figures, and the sentence `closestSentence` picks in each, in the text the
 * panel shows, judged against the golden quote and against its figures. A
 * declining reply links no marker, so it has none. */
export function claimsOf(
  text: string,
  sources: readonly ChatSource[],
  { spans, stored, textOf, answerContains }: Question,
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
    const picks = [...cited].map((source) => {
      const shown = highlightForCitation(
        textOf(source.documentId),
        source,
      ).cited;
      const at = closestSentence(shown, claim);
      const found = at && {
        sentence: shown.slice(at.start, at.end),
        span: {
          documentId: source.documentId,
          charStart: source.charStart + at.start,
          charEnd: source.charStart + at.end,
        },
      };
      const bold: Bold =
        found === null
          ? NO_BOLD
          : {
              sentence: found.sentence,
              commonWord: isCommonWord(shown, found.sentence, claim),
            };
      return { source, found, bold };
    });
    type Found = NonNullable<(typeof picks)[number]["found"]>;
    const pickOf = (
      { found, bold }: (typeof picks)[number],
      hit: (found: Found) => boolean,
    ): Pick => ({ ...bold, hit: found !== null && hit(found) });

    const closest = picks
      .filter(({ source }) => isAnswering(source, spans, stored))
      .map((pick) =>
        pickOf(pick, (found) =>
          spans.some((span) => overlaps(found.span, span)),
        ),
      );
    const figurePicks = picks.flatMap((pick) => {
      const carried = heldBy(figures, [pick.source.quote]).held;
      if (carried.length === 0) return [];
      return [
        pickOf(
          pick,
          (found) => heldBy(carried, [found.sentence]).held.length > 0,
        ),
      ];
    });

    return {
      claim,
      figures,
      missed,
      statesTheAnswer: grounds(claim, answerContains),
      closest,
      figurePicks,
      bolds: picks.map(({ bold }) => bold),
    };
  });
}

/** No answer pair and no figure pair: a claim neither yardstick judges, though
 * the panel can still set a sentence in bold for it. */
export function judgedByNeither(claim: Claim): boolean {
  return (
    !(claim.statesTheAnswer && claim.closest.length > 0) &&
    claim.figurePicks.length === 0
  );
}
