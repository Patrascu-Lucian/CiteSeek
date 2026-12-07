import { describe, expect, it } from "vitest";

import { cites, figuresIn, grounds, heldBy } from "./scoring";

describe("grounds", () => {
  it("does not read a value out of a longer number", () => {
    // The defect that produced it: "credits 5% … capped at 25%" scored the cap
    // as the rate, from one sentence.
    expect(grounds("capped at 25% in any month", ["5%"])).toBe(false);
    expect(grounds("credits 5% of the monthly fee", ["5%"])).toBe(true);
  });

  it("guards the trailing edge too, where a wrong answer looks right", () => {
    // The first fix only stopped a value being read out of a *longer prefix*.
    // Ten times the interval, and the wrong unit, both scored correct.
    expect(grounds("every 20000 operating hours", ["2,000", "2000"])).toBe(
      false,
    );
    expect(grounds("the press develops 90 kNm", ["90 kN"])).toBe(false);
    expect(grounds("every 2,000 operating hours", ["2,000"])).toBe(true);
  });

  it("accepts any of the spellings", () => {
    expect(grounds("about 90 kN of force", ["90 kilonewtons", "90 kN"])).toBe(
      true,
    );
  });

  it("treats the wanted string as text, not a pattern", () => {
    expect(grounds("the cap is 25 percent", ["25%"])).toBe(false);
    expect(grounds("set it to 3x5", ["3.5"])).toBe(false);
    expect(grounds("about 3.5 kN", ["3.5"])).toBe(true);
  });

  it("ignores case", () => {
    expect(grounds("USE ISO VG 46 OIL", ["iso vg 46"])).toBe(true);
  });

  it("bounds a want only where it begins or ends with a word character", () => {
    expect(grounds("priced at US$180 a night", ["$180"])).toBe(true);
    expect(grounds("interest of 5%p.a.", ["5%"])).toBe(true);
  });
});

describe("cites", () => {
  it("counts a marker the source list can resolve", () => {
    expect(cites("the deposit is five weeks [2].", 3)).toBe(true);
  });

  it("rejects a marker past the end of the list", () => {
    expect(cites("the deposit is five weeks [9].", 3)).toBe(false);
  });

  it("rejects a zero, which no passage carries", () => {
    expect(cites("see [0]", 3)).toBe(false);
  });

  it("counts the first and the last marker, two digits included", () => {
    expect(cites("one source [1].", 1)).toBe(true);
    expect(cites("the tenth [10].", 10)).toBe(true);
    expect(cites("the tenth [10].", 9)).toBe(false);
  });

  it("finds nothing in an uncited answer", () => {
    expect(cites("The press develops 90 kilonewtons.", 8)).toBe(false);
  });
});

describe("figuresIn", () => {
  it("reads each figure once, with its sign or suffix", () => {
    expect(
      figuresIn(
        "Hotels are capped at £180 outside London and £240 in it, on the 18th.",
      ),
    ).toEqual(["£180", "£240", "18th"]);
    expect(
      figuresIn("Within 30 days, 30 days at most, or 5% of 3.5k."),
    ).toEqual(["30", "5%", "3.5k"]);
  });

  it("reads a code whole, not the digits inside it", () => {
    expect(
      figuresIn("Fault E04 stops it, and four M16 bolts take 210 Nm."),
    ).toEqual(["E04", "M16", "210"]);
  });

  it("keeps the figure out of a compound, and the thousands together", () => {
    expect(figuresIn("The 60-day window covers £1,500.")).toEqual([
      "60",
      "£1,500",
    ]);
  });

  it("finds no figure in number words", () => {
    expect(figuresIn("Leave is twenty-eight days.")).toEqual([]);
  });
});

describe("heldBy", () => {
  const passages = [
    "Hotel bookings are capped at £180 per night.",
    "A 25% discount applies to every 20000 staff.",
  ];

  it("holds a figure that any cited passage carries", () => {
    expect(heldBy(["£180", "180", "25%"], passages)).toEqual({
      held: ["£180", "180", "25%"],
      missed: [],
    });
  });

  it("misses a figure read out of a longer one", () => {
    expect(heldBy(["5%", "2000", "£240"], passages)).toEqual({
      held: [],
      missed: ["5%", "2000", "£240"],
    });
  });

  it("holds a code that the passage carries whole", () => {
    // The defect that produced it: "07" read out of E07 was missed against a
    // manual that says E07.
    const claim = "The press stops at more than 5 bar, shown as code E07.";
    const passage = "E07 indicates a pressure sensor difference over 5 bar.";

    expect(heldBy(figuresIn(claim), [passage])).toEqual({
      held: ["5", "E07"],
      missed: [],
    });
  });
});
