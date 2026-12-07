import { describe, expect, it } from "vitest";

import type { ChatSource } from "./types";
import {
  CITATION_HREF_PREFIX,
  citationLabel,
  citationRunOf,
  citedMarkers,
  claimAt,
  inventedMarkersNote,
  linkCitationMarkers,
  markerVerdict,
  opensWithRefusal,
  unresolvedMarkers,
  parseCitationHref,
} from "./citations";

function source(overrides: Partial<ChatSource> = {}): ChatSource {
  return {
    marker: 1,
    chunkId: "chunk-1",
    documentId: "doc-1",
    filename: "handbook.pdf",
    pageNumber: 3,
    charStart: 0,
    charEnd: 10,
    quote: "some text",
    ...overrides,
  };
}

const href = (marker: number, run: number) =>
  `${CITATION_HREF_PREFIX}${marker}-${run}`;

describe("linkCitationMarkers", () => {
  it("rewrites a marker that has a source behind it", () => {
    const text = "Expenses are paid in 30 days [1].";

    expect(linkCitationMarkers(text, [source()])).toBe(
      `Expenses are paid in 30 days [1](${href(1, 0)}).`,
    );
  });

  it("leaves a marker with no matching source as plain text", () => {
    // The anti-hallucination property, made visible: an invented [7] has
    // nothing to link to, so it never becomes a chip.
    const text = "A claim [7] with no passage behind it.";

    expect(linkCitationMarkers(text, [source()])).toBe(text);
  });

  it("rewrites several markers in one sentence", () => {
    const text = "Both [1] and [2] agree.";

    const linked = linkCitationMarkers(text, [
      source({ marker: 1 }),
      source({ marker: 2, chunkId: "chunk-2" }),
    ]);

    expect(linked).toBe(
      `Both [1](${href(1, 0)}) and [2](${href(2, 1)}) agree.`,
    );
  });

  it("rewrites a grouped marker as one chip per source", () => {
    // Observed in production: told that a sentence may carry several markers,
    // the model writes [1, 2] rather than [1][2]. A single-number pattern misses
    // it entirely and the citation renders as dead text.
    const linked = linkCitationMarkers("Both agree [1, 2].", [
      source({ marker: 1 }),
      source({ marker: 2, chunkId: "chunk-2" }),
    ]);

    expect(linked).toBe(`Both agree [1](${href(1, 0)}) [2](${href(2, 0)}).`);
  });

  it("accepts a group written without spaces", () => {
    const linked = linkCitationMarkers("Both [1,2] agree.", [
      source({ marker: 1 }),
      source({ marker: 2, chunkId: "chunk-2" }),
    ]);

    expect(linked).toContain(`[1](${href(1, 0)})`);
    expect(linked).toContain(`[2](${href(2, 0)})`);
  });

  it("handles a group of three", () => {
    const sources = [1, 2, 3].map((marker) =>
      source({ marker, chunkId: `chunk-${marker}` }),
    );

    expect(linkCitationMarkers("All [1, 2, 3] agree.", sources)).toBe(
      `All [1](${href(1, 0)}) [2](${href(2, 0)}) [3](${href(3, 0)}) agree.`,
    );
  });

  it("separates adjacent markers so two chips do not read as one number", () => {
    // The model writes [3][5]. On screen the chips are distinct either way, but
    // copying the answer flattens them to "35" — a marker that cannot exist,
    // since retrieval returns at most eight passages.
    const linked = linkCitationMarkers("Both [3][5] agree.", [
      source({ marker: 3, chunkId: "chunk-3" }),
      source({ marker: 5, chunkId: "chunk-5" }),
    ]);

    expect(linked).toBe(`Both [3](${href(3, 0)}) [5](${href(5, 0)}) agree.`);
  });

  it("separates an adjacent run of three", () => {
    const sources = [1, 2, 3].map((marker) =>
      source({ marker, chunkId: `chunk-${marker}` }),
    );

    expect(linkCitationMarkers("All [1][2][3].", sources)).toBe(
      `All [1](${href(1, 0)}) [2](${href(2, 0)}) [3](${href(3, 0)}).`,
    );
  });

  it("leaves an adjacent run alone when any member is invented", () => {
    const text = "Both [1][7] agree.";

    expect(linkCitationMarkers(text, [source({ marker: 1 })])).toBe(text);
  });

  it("leaves a group alone when any member is invented", () => {
    // All or nothing. Linking only the resolvable half would silently drop the
    // invented one and make the answer look better sourced than it is.
    const text = "Both [1, 7] agree.";

    expect(linkCitationMarkers(text, [source({ marker: 1 })])).toBe(text);
  });

  it("leaves an existing markdown link alone", () => {
    // `[1](https://…)` is a link the model wrote, not a citation marker.
    const text = "See [1](https://example.com) for details.";

    expect(linkCitationMarkers(text, [source()])).toBe(text);
  });

  it("returns the text unchanged when there are no sources", () => {
    const text = "A refusal mentions no passages [1].";

    expect(linkCitationMarkers(text, [])).toBe(text);
  });

  it("leaves bracketed non-numbers alone", () => {
    const text = "An array literal [x] and a footnote [note].";

    expect(linkCitationMarkers(text, [source()])).toBe(text);
  });

  it("counts a run it leaves unlinked, so the run still finds its sentence", () => {
    const text = "Made up [7]. Real [1].";

    expect(linkCitationMarkers(text, [source()])).toBe(
      `Made up [7]. Real [1](${href(1, 1)}).`,
    );
    expect(claimAt(text, 1)).toBe("Real.");
  });
});

describe("parseCitationHref", () => {
  it("reads the marker out of a citation href", () => {
    expect(parseCitationHref(href(2, 0))).toBe(2);
    expect(parseCitationHref(href(12, 34))).toBe(12);
  });

  it("reads one the markdown sanitizer has prefixed", () => {
    expect(parseCitationHref("#user-content-citation-3-0")).toBe(3);
  });

  it("returns null for an ordinary link", () => {
    expect(parseCitationHref("https://example.com")).toBeNull();
    expect(parseCitationHref("#some-heading")).toBeNull();
    expect(parseCitationHref("#user-content-some-heading")).toBeNull();
  });

  it("returns null for a missing href", () => {
    expect(parseCitationHref(undefined)).toBeNull();
  });

  it("rejects a non-numeric or zero marker", () => {
    expect(parseCitationHref(`${CITATION_HREF_PREFIX}abc-0`)).toBeNull();
    expect(parseCitationHref(href(0, 0))).toBeNull();
  });

  it("rejects anything around the marker and its run", () => {
    expect(parseCitationHref(`${CITATION_HREF_PREFIX}2`)).toBeNull();
    expect(parseCitationHref(`${CITATION_HREF_PREFIX}x2-0`)).toBeNull();
    expect(parseCitationHref(`${CITATION_HREF_PREFIX}2-0x`)).toBeNull();
  });
});

describe("citationRunOf", () => {
  it("reads the run, plain or prefixed by the sanitizer", () => {
    expect(citationRunOf(href(2, 0))).toBe(0);
    expect(citationRunOf(href(1, 34))).toBe(34);
    expect(citationRunOf("#user-content-citation-3-5")).toBe(5);
  });

  it("returns null for anything that is not a citation", () => {
    expect(citationRunOf("#some-heading")).toBeNull();
    expect(citationRunOf(href(0, 1))).toBeNull();
    expect(citationRunOf(undefined)).toBeNull();
  });
});

describe("claimAt", () => {
  it("takes the sentence its run stands in", () => {
    const text = "Leave is 25 days [1]. Carry-over is capped at 5 [2].";

    expect(claimAt(text, 0)).toBe("Leave is 25 days.");
    expect(claimAt(text, 1)).toBe("Carry-over is capped at 5.");
  });

  it("keeps the whole sentence when it carries several runs", () => {
    const text = "Leave is 25 days [1] and carry-over 5 [2]. Next [3].";

    expect(claimAt(text, 1)).toBe("Leave is 25 days and carry-over 5.");
  });

  it("gives a run after the full stop to the sentence before", () => {
    const text = "Leave is 25 days. [1] Carry-over is 5. [2]";

    expect(claimAt(text, 0)).toBe("Leave is 25 days.");
    expect(claimAt(text, 1)).toBe("Carry-over is 5.");
  });

  it("keeps a run that opens the answer with its own sentence", () => {
    expect(claimAt("[1] Leave is 25 days.", 0)).toBe("Leave is 25 days.");
  });

  it("gives a run on an indented line to the sentence above it", () => {
    expect(claimAt("- Leave is 25 days.\n  [1]", 0)).toBe("Leave is 25 days.");
    expect(claimAt("Leave is 25 days.\n\n  [1]", 0)).toBe("Leave is 25 days.");
  });

  it("counts a grouped run once", () => {
    const text = "Leave is 25 days [1, 2]. Next [3][4]. Last [5].";

    expect(claimAt(text, 1)).toBe("Next.");
    expect(claimAt(text, 2)).toBe("Last.");
  });

  it("returns plain text, without emphasis", () => {
    expect(claimAt("**Leave**  is *25*\tdays [1].", 0)).toBe(
      "Leave is 25 days.",
    );
    expect(claimAt("The __policy__ covers _remote_ staff [1].", 0)).toBe(
      "The policy covers remote staff.",
    );
  });

  it("keeps what only looks like emphasis", () => {
    expect(claimAt("See file_name and snake_case_too [1].", 0)).toBe(
      "See file_name and snake_case_too.",
    );
    expect(claimAt("It is 2 * 3 * 4 [1].", 0)).toBe("It is 2 * 3 * 4.");
  });

  it("drops a list item's marker", () => {
    const text =
      "- One [1]\n* Two [2]\n+ Three [3]\n4. four [4]\n5) Five [5]\n12) twelve [6]";

    expect([0, 1, 2, 3, 4, 5].map((run) => claimAt(text, run))).toEqual([
      "One",
      "Two",
      "Three",
      "four",
      "Five",
      "twelve",
    ]);
  });

  it("keeps a dash that is not a list item's", () => {
    expect(claimAt("-5 degrees is the low [1].", 0)).toBe(
      "-5 degrees is the low.",
    );
  });

  it("keeps a sentence the answer breaks across lines whole", () => {
    expect(
      claimAt("The deposit is protected\nwithin 30 days of receipt [1].", 0),
    ).toBe("The deposit is protected within 30 days of receipt.");
  });

  it("keeps a heading and a paragraph to their own lines", () => {
    // Breaks the page renders too, so they are not joined like a soft wrap.
    expect(claimAt("## Leave\nLeave is 25 days [1].", 0)).toBe(
      "Leave is 25 days.",
    );
    expect(claimAt("Leave is 25 days [1]\n## Carry-over", 0)).toBe(
      "Leave is 25 days",
    );
    expect(claimAt("Leave is 25 days\n\nCarry-over is 5 [1].", 0)).toBe(
      "Carry-over is 5.",
    );
    expect(claimAt("Leave is 25 days\n  \nCarry-over is 5 [1].", 0)).toBe(
      "Carry-over is 5.",
    );
  });

  it("joins a line that only looks like a heading or a list item", () => {
    expect(
      [
        "Room # 12 is free\nfrom noon [1].",
        "C# is used\nfor the tooling [1].",
        "#1 priority is\nsafety [1].",
        "Hotels cost\n£180 - £240 a night [1].",
        "Leave applies to\nfull- and part-time staff [1].",
      ].map((text) => claimAt(text, 0)),
    ).toEqual([
      "Room # 12 is free from noon.",
      "C# is used for the tooling.",
      "#1 priority is safety.",
      "Hotels cost £180 - £240 a night.",
      "Leave applies to full- and part-time staff.",
    ]);
  });

  it("returns a link as its text", () => {
    expect(
      claimAt(
        "See [the leave policy](https://example.com/leave) for the rest [1].",
        0,
      ),
    ).toBe("See the leave policy for the rest.");
  });

  it("drops inline code's backticks", () => {
    expect(claimAt("Set `MAX_DAYS` to 25 in the form [1].", 0)).toBe(
      "Set MAX_DAYS to 25 in the form.",
    );
  });

  it("drops a heading's marks", () => {
    expect(claimAt("## Leave is 25 days [1]\nMore follows.", 0)).toBe(
      "Leave is 25 days",
    );
  });

  it("quotes the row a marker is in, not the whole table", () => {
    const text = [
      "The limits are:",
      "| Item | Limit |",
      "| --- | --- |",
      "| Hotel | £180 a night [1] |",
      "| Meal | £40 a day [2] |",
    ].join("\n");

    expect(claimAt(text, 0)).toBe("| Hotel | £180 a night |");
    expect(claimAt(text, 1)).toBe("| Meal | £40 a day |");
  });

  it("quotes one line of a blockquote", () => {
    const text =
      "> Receipts are required for every claim [1]\n> A bank statement is not a receipt [2]";

    expect(claimAt(text, 1)).toBe("> A bank statement is not a receipt");
  });

  it("leaves an abbreviation and a quoted sentence whole", () => {
    expect(
      claimAt("Claims over £500, e.g. a laptop, need approval [1].", 0),
    ).toBe("Claims over £500, e.g. a laptop, need approval.");
    expect(claimAt('The handbook says "Receipts are required." [1]', 0)).toBe(
      'The handbook says "Receipts are required."',
    );
  });

  it("returns null for a run the text does not have", () => {
    expect(claimAt("Nothing cited here.", 0)).toBeNull();
    expect(claimAt("One claim [1].", 1)).toBeNull();
  });
});

describe("citationLabel", () => {
  it("names the document and page, not just the number", () => {
    // "1" read aloud on its own says nothing about what opening it will show.
    expect(citationLabel(source())).toBe("Citation 1: handbook.pdf, page 3");
  });

  it("omits the page for formats that have none", () => {
    expect(
      citationLabel(source({ pageNumber: null, filename: "notes.md" })),
    ).toBe("Citation 1: notes.md");
  });
});

describe("unresolvedMarkers", () => {
  it("names the number the model invented", () => {
    expect(unresolvedMarkers("A claim [7].", [source()])).toEqual([7]);
  });

  it("says nothing when every marker resolves", () => {
    expect(unresolvedMarkers("A claim [1].", [source()])).toEqual([]);
  });

  it("reports each invented number once, in order", () => {
    // The same fabricated marker twice is one thing to tell the reader.
    const text = "First [5], then [3], then [5] again.";

    expect(unresolvedMarkers(text, [source()])).toEqual([3, 5]);
  });

  it("picks the invented number out of a group that also has a real one", () => {
    // `linkCitationMarkers` leaves the whole run literal, so [1] is unlinked
    // too; the number worth naming is the one that does not exist.
    expect(unresolvedMarkers("Both [1][9] agree.", [source()])).toEqual([9]);
  });

  it("treats every marker as invented when nothing was retrieved", () => {
    expect(unresolvedMarkers("A claim [1].", [])).toEqual([1]);
  });

  it("ignores a bracket that is a markdown link, not a marker", () => {
    // The same negative lookahead `linkCitationMarkers` relies on: `[1](url)`
    // is a link the model wrote, not a citation.
    expect(
      unresolvedMarkers("See [9](https://x.example).", [source()]),
    ).toEqual([]);
  });
});

describe("citedMarkers", () => {
  it("reports the markers a passage actually backs", () => {
    expect(citedMarkers("A claim [1].", [source()])).toEqual([1]);
  });

  it("is empty when the answer pointed at nothing", () => {
    // The case worth telling the reader about: passages were found and the
    // model cited none of them.
    expect(citedMarkers("You can upload up to 2 files.", [source()])).toEqual(
      [],
    );
  });

  it("does not count a number the model invented", () => {
    expect(citedMarkers("A claim [7].", [source()])).toEqual([]);
  });

  it("ignores a bare number that is not a marker", () => {
    // "up to 2 files" must not read as a citation of passage 2.
    expect(
      citedMarkers("Up to 2 files, over 30 days.", [
        source({ marker: 2 }),
        source({ marker: 30, chunkId: "c30" }),
      ]),
    ).toEqual([]);
  });
});

describe("opensWithRefusal", () => {
  it("recognizes the declining form rule 7 asks for", () => {
    expect(opensWithRefusal("The documents do not cover parking.")).toBe(true);
  });

  it("reads past leading whitespace and an opening quote", () => {
    expect(opensWithRefusal("  The documents do not cover parking.")).toBe(
      true,
    );
    expect(opensWithRefusal("“The documents do not cover parking.”")).toBe(
      true,
    );
  });

  it("does not care about the opener's case", () => {
    expect(opensWithRefusal("the documents do not cover parking.")).toBe(true);
  });

  it("counts the opener only at the start", () => {
    // An answer can quote the phrase; only a reply that opens with it declines.
    expect(
      opensWithRefusal(
        "Parking is free [1]. The documents do not cover tolls.",
      ),
    ).toBe(false);
  });

  it('recognizes "specify", which the eval caught declining', () => {
    // One reply in sixty in each committed report, every time a decline.
    expect(
      opensWithRefusal("The documents do not specify which inhibitor [3]."),
    ).toBe(true);
  });

  it('recognizes "mention", which the eval caught declining', () => {
    // Two replies in the 90-reply report, both on the laptop warranty.
    expect(
      opensWithRefusal(
        "The documents do not mention a warranty on company laptops; they state that equipment failing within the three-year period is replaced rather than repaired [3].",
      ),
    ).toBe(true);
  });

  it("does not stretch to every reply that opens alike", () => {
    // "The documents do not" alone would take this true answer (ADR 058).
    expect(
      opensWithRefusal(
        "The documents do not require a certificate for seven days or fewer [3].",
      ),
    ).toBe(false);
  });

  it("strips a quote only where it opens the reply", () => {
    // Removed anywhere, a stray quote would splice a declining opener together.
    expect(opensWithRefusal('The doc"uments do not cover parking.')).toBe(
      false,
    );
  });
});

describe("a declining reply's markers", () => {
  const three = [
    source({ marker: 1 }),
    source({ marker: 2, chunkId: "chunk-2" }),
    source({ marker: 3, chunkId: "chunk-3" }),
  ];
  const declining =
    "The documents do not cover the warranty; they mention the guard [1][2] and storage [3].";

  it("are left as text, though every one resolves", () => {
    expect(linkCitationMarkers(declining, three)).toBe(declining);
  });

  it("are neither linked nor reported as invented", () => {
    // One situation, one note: a declining reply is not also told its marker
    // was invented.
    expect(
      markerVerdict("The documents do not cover the warranty [1][9].", three),
    ).toEqual({ linked: [], invented: [], declined: true });
  });

  it("do not make a reply without markers a declined one", () => {
    // Nothing was unlinked, so there is nothing to explain.
    expect(markerVerdict("The documents do not cover parking.", three)).toEqual(
      { linked: [], invented: [], declined: false },
    );
  });
});

describe("markerVerdict", () => {
  const two = [source({ marker: 1 }), source({ marker: 2, chunkId: "c2" })];

  it("lists exactly the markers drawn as chips", () => {
    // `[1][7]` is all or nothing, so its `1` is not a chip; `[2]` is.
    expect(markerVerdict("Mixed [1][7], then [2] and [2].", two)).toEqual({
      linked: [2],
      invented: [7],
      declined: false,
    });
  });

  it("keeps the links of an answer that says what is not mentioned later", () => {
    expect(
      markerVerdict(
        "Equipment that fails within three years is replaced [1]. The documents do not mention a warranty.",
        two,
      ),
    ).toEqual({ linked: [1], invented: [], declined: false });
  });
});

describe("inventedMarkersNote", () => {
  // Pinned whole here as well as on the page: the clipboard sends these exact
  // words, and the page's test sits outside the mutation run's scope.
  it("speaks of one number in the singular", () => {
    expect(inventedMarkersNote([7])).toEqual({
      list: "[7]",
      explanation:
        "is not one of the passages found, so it is not a link. Treat that claim as unsupported.",
    });
  });

  it("lists several, separated, in the plural", () => {
    expect(inventedMarkersNote([7, 9])).toEqual({
      list: "[7], [9]",
      explanation:
        "are not among the passages found, so they are not links. Treat those claims as unsupported.",
    });
  });
});
