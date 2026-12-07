import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { chunkText } from "./chunking";
import { extractText } from "./extract";
import {
  closestSentence,
  highlightForCitation,
  unwrapForDisplay,
} from "./highlight";

const handbookText = async () =>
  (
    await extractText(
      new Uint8Array(
        readFileSync(
          join(
            import.meta.dirname,
            "..",
            "db",
            "fixtures",
            "northwind-remote-work-handbook.pdf",
          ),
        ),
      ),
      "application/pdf",
    )
  ).text;

describe("highlightForCitation", () => {
  const TEXT = "Before it. The cited passage. After it.";
  const CITED = "The cited passage.";
  const START = TEXT.indexOf(CITED);

  it("splits the document around the cited span", () => {
    const highlight = highlightForCitation(TEXT, {
      charStart: START,
      charEnd: START + CITED.length,
      quote: CITED,
    });

    expect(highlight.before).toBe("Before it. ");
    expect(highlight.cited).toBe(CITED);
    expect(highlight.after).toBe(" After it.");
    expect(highlight.matchesQuote).toBe(true);
  });

  it("reassembles into the document as displayed, one character for one", () => {
    const text = "Before it.\nThe cited\npassage. After it.";
    const quote = "The cited\npassage.";
    const start = text.indexOf(quote);

    const { before, cited, after } = highlightForCitation(text, {
      charStart: start,
      charEnd: start + quote.length,
      quote,
    });

    // Nothing is dropped or duplicated: the reader sees the whole document,
    // with one region marked.
    expect(before + cited + after).toBe(unwrapForDisplay(text));
    expect(before + cited + after).toHaveLength(text.length);
  });

  it("reports a mismatch when the document changed under the citation", () => {
    // Re-uploaded, or re-extracted by a different parser version. The offsets
    // now point somewhere else, and highlighting that confidently would be the
    // worst failure this product has: a precise-looking citation that is wrong.
    const highlight = highlightForCitation("Completely different text here.", {
      charStart: START,
      charEnd: START + CITED.length,
      quote: CITED,
    });

    expect(highlight.matchesQuote).toBe(false);
  });

  it("clamps offsets that run past the end of the text", () => {
    const highlight = highlightForCitation("Short.", {
      charStart: 100,
      charEnd: 200,
      quote: "anything",
    });

    // Truncated text should degrade to an empty highlight, not throw.
    expect(highlight.cited).toBe("");
    expect(highlight.matchesQuote).toBe(false);
    expect(highlight.before).toBe("Short.");
  });

  it("survives a reversed span", () => {
    const highlight = highlightForCitation(TEXT, {
      charStart: 20,
      charEnd: 5,
      quote: "",
    });

    expect(highlight.cited).toBe("");
    expect(highlight.before + highlight.after).toBe(TEXT);
  });

  it("handles a citation at the very start", () => {
    const highlight = highlightForCitation(TEXT, {
      charStart: 0,
      charEnd: 10,
      quote: "Before it.",
    });

    expect(highlight.before).toBe("");
    expect(highlight.matchesQuote).toBe(true);
  });

  it("counts astral characters the way chunking measured them", () => {
    // UTF-16 code units, matching JavaScript string indexing and Postgres text.
    // A byte-based implementation would slice a surrogate pair in half here.
    const text = "Emoji 👋 then the cited bit.";
    const quote = "the cited bit.";
    const start = text.indexOf(quote);

    const highlight = highlightForCitation(text, {
      charStart: start,
      charEnd: start + quote.length,
      quote,
    });

    expect(highlight.cited).toBe(quote);
    expect(highlight.matchesQuote).toBe(true);
  });
});

describe("the citation invariant, end to end", () => {
  it("highlights exactly what the chunker recorded, in a real PDF", async () => {
    // The chain in one assertion: chunking chooses offsets against the
    // canonical text, ingestion stores that text as contentText, and the panel
    // slices it back out. Every chunk must round-trip, unwrapped as shown.
    const text = await handbookText();
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(0);

    for (const chunk of chunks) {
      const highlight = highlightForCitation(text, {
        charStart: chunk.charStart,
        charEnd: chunk.charEnd,
        quote: chunk.content,
      });

      expect(highlight.cited).toBe(unwrapForDisplay(chunk.content));
      expect(highlight.matchesQuote).toBe(true);
    }
  });
});

describe("unwrapForDisplay", () => {
  it("joins a line the page broke mid-sentence", () => {
    expect(unwrapForDisplay("Leave\nrequests are approved.")).toBe(
      "Leave requests are approved.",
    );
  });

  it("keeps a break before a capital, a digit or a list marker", () => {
    const text =
      "Time off\nAnnual leave is 28 days.\n- One\n2. Two\n£150 a night";

    expect(unwrapForDisplay(text)).toBe(text);
  });

  it("keeps a blank line, even before a lowercase one", () => {
    const text = "One paragraph.\n\nlowercase opens the next.";

    expect(unwrapForDisplay(text)).toBe(text);
  });

  it("joins before any lowercase letter, not only an ASCII one", () => {
    expect(unwrapForDisplay("Le congé\nécrit")).toBe("Le congé écrit");
  });

  it("changes no length, so stored offsets still index it", () => {
    const text = "Leave\nrequests of five days\nor fewer.\n\nNext.";

    expect(unwrapForDisplay(text)).toHaveLength(text.length);
  });

  it("shows a citation unwrapped, and checks it against the stored text", () => {
    const text = "Before.\nLeave\nrequests are approved.";
    const quote = "Leave\nrequests are approved.";
    const start = text.indexOf(quote);

    const highlight = highlightForCitation(text, {
      charStart: start,
      charEnd: start + quote.length,
      quote,
    });

    expect(highlight.before).toBe("Before.\n");
    expect(highlight.cited).toBe("Leave requests are approved.");
    expect(highlight.matchesQuote).toBe(true);
  });
});

describe("unwrapForDisplay on the documents it will meet", () => {
  const handbook = async () =>
    unwrapForDisplay(await handbookText()).split("\n");

  it("keeps every heading of the demo handbook on its own line", async () => {
    expect(await handbook()).toEqual(
      expect.arrayContaining([
        "Northwind Remote Work Handbook",
        "Expenses and reimbursement",
        "Equipment",
        "Working hours and availability",
        "Time off",
        "Travel",
        "Data handling",
        "Leaving the company",
      ]),
    );
  });

  it("joins the passage the demo's first question cites into one line", async () => {
    expect(await handbook()).toContain(
      "Annual leave is 28 days plus public holidays, and unused leave does not carry over. Leave requests of five days or fewer are approved automatically. Longer requests need a line manager's approval and at least three weeks' notice.",
    );
  });

  it.each([
    "harbourline-equipment-manual.md",
    "larkfield-tenancy-agreement.md",
    "meridian-support-policy.md",
  ])("keeps every heading of %s on its own line", (name) => {
    const text = readFileSync(
      join(import.meta.dirname, "..", "..", "eval", "fixtures", name),
      "utf8",
    ).replace(/\r\n/g, "\n");
    const headings = text.split("\n").filter((line) => /^#{1,6} /.test(line));

    expect(headings.length).toBeGreaterThan(0);
    expect(unwrapForDisplay(text).split("\n")).toEqual(
      expect.arrayContaining(headings),
    );
  });
});

describe("closestSentence", () => {
  const span = (cited: string, claim: string) => {
    const found = closestSentence(cited, claim);
    return found === null ? null : cited.slice(found.start, found.end);
  };

  it("finds the sentence each demo claim rests on, in the handbook's passages", async () => {
    const text = await handbookText();
    const passages = chunkText(text).map(
      (chunk) =>
        highlightForCitation(text, {
          charStart: chunk.charStart,
          charEnd: chunk.charEnd,
          quote: chunk.content,
        }).cited,
    );
    const passage = (opening: string) => {
      const found = passages.find((cited) => cited.startsWith(opening));
      expect(found, `no passage opens "${opening}"`).toBeDefined();
      return found!;
    };

    expect(
      span(
        passage("before the purchase is made"),
        "Receipts are required for every claim regardless of value, and a bank statement is not a receipt.",
      ),
    ).toBe("Receipts are required for every claim regardless of value.");
    expect(
      span(
        passage("reviewed every six months"),
        "Employees get 28 days of annual leave plus public holidays.",
      ),
    ).toBe(
      "Annual leave is 28 days plus public holidays, and unused leave does not carry over.",
    );
    expect(
      span(
        passage("team for at least four hours"),
        "You must overlap with your team for at least four hours per day.",
      ),
    ).toBe(
      "team for at least four hours per day, and to record those overlap hours in the shared calendar.",
    );
    expect(
      span(
        passage("by the security team"),
        "Personal accounts may not be used for company work, including cloud storage.",
      ),
    ).toBe(
      "Personal accounts may not be used for company work, including cloud storage and note-taking applications.",
    );
  });

  it("weights a shared word by how rare it is in the passage", () => {
    const cited =
      "Leave is approved by managers. Leave carries over. Receipts are kept.";

    expect(span(cited, "leave receipts")).toBe("Receipts are kept.");
  });

  it("gives a tie to the earlier sentence", () => {
    expect(span("Leave is 25 days. Leave is approved.", "leave")).toBe(
      "Leave is 25 days.",
    );
  });

  it("counts a figure however short, and a word from three letters", () => {
    expect(span("Carry-over is 5 days. Leave is 18 days.", "18 days")).toBe(
      "Leave is 18 days.",
    );
    expect(span("Leave is approved. The fee is waived.", "fee")).toBe(
      "The fee is waived.",
    );
  });

  it("returns nothing when no word is shared", () => {
    const cited = "Leave is approved. The fee is waived.";

    expect(span(cited, "Hotels are booked.")).toBeNull();
    expect(span(cited, "It is")).toBeNull();
  });

  it("returns nothing when the sentence is four fifths of the passage", () => {
    // 40 characters of 50, then of 51.
    const sentence = "Receipts are required for all claims ok.";

    expect(span(`${sentence} Fine too.`, "receipts")).toBeNull();
    expect(span(`${sentence} Fine too.\n\n\n`, "receipts")).toBeNull();
    expect(span(`${sentence} Fine also.`, "receipts")).toBe(sentence);
    expect(span("Receipts are required.", "receipts")).toBeNull();
  });

  it("reads letters beyond ASCII, in either case", () => {
    expect(
      span(
        "Les frais sont remboursés. Le congé annuel est de 25 jours.",
        "CONGÉ ANNUEL",
      ),
    ).toBe("Le congé annuel est de 25 jours.");
  });

  it("leaves the space around the sentence out of its offsets", () => {
    expect(
      span("First line here.\n  Second line about receipts.\n", "receipts"),
    ).toBe("Second line about receipts.");
  });
});
