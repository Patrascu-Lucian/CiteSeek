import { describe, expect, it } from "vitest";

import type { ChatSource } from "../lib/ai/types";
import type { Span } from "../lib/rag/eval-metrics";
import {
  type Claim,
  claimsOf,
  judgedByNeither,
  type Question,
} from "./support";

const A =
  "Hotel bookings are capped at £180 per night.\nMeals are capped at £40 a day.";
const B =
  "Approved claims are paid\nwithin 30 days.\nReceipts are required for every claim.";
const TEXT = `${A}\n${B}`;

const span = (quote: string): Span => {
  const charStart = TEXT.indexOf(quote);
  return { documentId: "doc-1", charStart, charEnd: charStart + quote.length };
};

const source = (marker: number, quote: string): ChatSource => ({
  marker,
  chunkId: `chunk-${String(marker)}`,
  filename: "policy.md",
  pageNumber: null,
  ...span(quote),
  quote,
});

const question: Question = {
  spans: [span("Approved claims are paid\nwithin 30 days.")],
  stored: [span(A), span(B)],
  textOf: () => TEXT,
  answerContains: ["30 days"],
};

describe("claimsOf", () => {
  it("holds one sentence with two runs to the passages of both", () => {
    const claims = claimsOf(
      "Meals are capped at £40 [1] and hotels at £180 [2].",
      [
        source(1, "Meals are capped at £40 a day."),
        source(2, "Hotel bookings are capped at £180 per night."),
      ],
      question,
    );

    expect(claims).toHaveLength(1);
    expect(claims[0]!.missed).toEqual([]);
  });

  it("skips a run with a marker no passage backs", () => {
    expect(
      claimsOf("Hotels are capped at £180 [1][9].", [source(1, A)], question),
    ).toEqual([]);
  });

  it("finds nothing in a declining reply", () => {
    expect(
      claimsOf(
        "The documents do not cover parking [1].",
        [source(1, A)],
        question,
      ),
    ).toEqual([]);
  });

  it("picks the sentence from the passage as the panel shows it", () => {
    const [claim] = claimsOf(
      "Claims are paid within 30 days [1].",
      [source(1, B)],
      question,
    );

    expect(claim!.closest).toEqual([
      {
        hit: true,
        sentence: "Approved claims are paid within 30 days.",
        commonWord: false,
      },
    ]);
  });

  it("judges only the passages that hold the answer", () => {
    const [claim] = claimsOf(
      "Hotels are capped at £180 [1], and claims are paid within 30 days [2].",
      [source(1, A), source(2, B)],
      question,
    );

    expect(claim!.closest).toHaveLength(1);
  });

  it("checks a sentence against the passages it cites, not every one given", () => {
    const [claim] = claimsOf(
      "Claims are paid within 30 days [1].",
      [source(1, A), source(2, B)],
      question,
    );

    expect(claim).toEqual(
      expect.objectContaining({ missed: ["30"], closest: [] }),
    );
  });

  it("skips a run whose sentence is only markers", () => {
    expect(claimsOf("[1]", [source(1, A)], question)).toEqual([]);
  });

  it("records no pick when the best sentence is most of the passage", () => {
    const [claim] = claimsOf(
      "Claims are paid within 30 days [1].",
      [source(1, "Approved claims are paid\nwithin 30 days.")],
      question,
    );

    expect(claim!.closest).toEqual([
      { hit: false, sentence: null, commonWord: false },
    ]);
    expect(claim!.bolds).toEqual([{ sentence: null, commonWord: false }]);
  });

  it("gives every cited passage a bold, whether a yardstick judges it or not", () => {
    const [claim] = claimsOf(
      "Receipts are required for every claim [1][2].",
      [source(1, A), source(2, B)],
      question,
    );

    expect(claim!.bolds).toEqual([
      {
        sentence: "Hotel bookings are capped at £180 per night.",
        commonWord: true,
      },
      { sentence: "Receipts are required for every claim.", commonWord: false },
    ]);
  });

  it("places a pick after the passage's first sentence at its own offset", () => {
    const onTheQuote = (quote: string) =>
      claimsOf(
        "Claims are paid within 30 days [1].",
        [source(1, "Meals are capped at £40 a day.\nApproved claims are paid")],
        { ...question, spans: [span(quote)] },
      )[0]!.closest;

    expect(onTheQuote("Approved claims are paid")).toEqual([
      { hit: true, sentence: "Approved claims are paid", commonWord: false },
    ]);
    expect(onTheQuote("Meals are capped at £40 a day.")[0]!.hit).toBe(false);
  });

  it("marks the claim that states the answer, and not one about another fact", () => {
    const claims = claimsOf(
      "Claims are paid within 30 days [1]. Receipts are required for every claim [1].",
      [source(1, B)],
      question,
    );

    expect(claims.map((claim) => claim.statesTheAnswer)).toEqual([true, false]);
  });

  it("pairs a figure only with a passage that carries one", () => {
    const [claim] = claimsOf(
      "Claims are paid within 30 days [1][2].",
      [source(1, A), source(2, B)],
      question,
    );

    expect(claim!.figurePicks).toEqual([
      {
        hit: true,
        sentence: "Approved claims are paid within 30 days.",
        commonWord: false,
      },
    ]);
  });

  it("misses a figure pair whose pick lacks the figure", () => {
    const [claim] = claimsOf(
      "Hotel bookings and meals are capped at £40 per night [1].",
      [source(1, A)],
      question,
    );

    expect(claim!.figurePicks).toEqual([
      {
        hit: false,
        sentence: "Hotel bookings are capped at £180 per night.",
        commonWord: false,
      },
    ]);
  });

  it("flags a pick that shares only words most sentences hold", () => {
    const pick = (text: string) =>
      claimsOf(text, [source(1, B)], question)[0]!.closest[0]!;

    expect(pick("These are the rules [1].").commonWord).toBe(true);
    expect(pick("Claims are paid within 30 days [1].").commonWord).toBe(false);
  });

  it("counts common words over the sentences the picker reads", () => {
    // Joined at the figure break, "per" is in one sentence of two; cut there,
    // it would be in two of three, which reads as common.
    const passage =
      "The cap is set.\nHotel rooms per stay are capped at\n£180 per night.";
    const [claim] = claimsOf(
      "It is charged per person [1].",
      [
        {
          ...source(1, A),
          charStart: 0,
          charEnd: passage.length,
          quote: passage,
        },
      ],
      { ...question, textOf: () => passage },
    );

    expect(claim!.bolds).toEqual([
      {
        sentence: "Hotel rooms per stay are capped at\n£180 per night.",
        commonWord: false,
      },
    ]);
  });

  it("counts a hit on any of the question's quotes", () => {
    const [claim] = claimsOf(
      "Claims are paid within 30 days [1].",
      [source(1, B)],
      {
        ...question,
        spans: [...question.spans, span("Meals are capped at £40 a day.")],
      },
    );

    expect(claim!.closest[0]!.hit).toBe(true);
  });
});

describe("judgedByNeither", () => {
  const PICK = { hit: true, sentence: "A sentence.", commonWord: false };
  const CLAIM: Claim = {
    claim: "A claim.",
    figures: [],
    missed: [],
    statesTheAnswer: false,
    closest: [],
    figurePicks: [],
    bolds: [],
  };

  it.each<[string, boolean, Partial<Claim>]>([
    [
      "states the answer a cited passage holds",
      false,
      { statesTheAnswer: true, closest: [PICK] },
    ],
    ["has a figure a cited passage carries", false, { figurePicks: [PICK] }],
    [
      "states the answer no cited passage holds",
      true,
      { statesTheAnswer: true },
    ],
    [
      "cites the answering passage about another fact",
      true,
      { closest: [PICK] },
    ],
  ])("a claim that %s is judged by neither: %s", (_, neither, fields) => {
    expect(judgedByNeither({ ...CLAIM, ...fields })).toBe(neither);
  });
});
