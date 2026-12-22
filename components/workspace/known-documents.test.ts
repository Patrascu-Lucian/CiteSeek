import { describe, expect, it } from "vitest";

import type { DocumentSummary } from "@/lib/documents/queries";

import {
  NOTHING_KNOWN,
  isGone,
  shownDocuments,
  withDeleted,
  withList,
} from "./known-documents";

const doc = (id: string) => ({ id }) as DocumentSummary;
const shown = (known: Parameters<typeof shownDocuments>[0]) =>
  shownDocuments(known).map(({ id }) => id);

const listed = withList(NOTHING_KNOWN, [doc("a"), doc("b")]);

describe("what a page knows about its documents", () => {
  it("takes a confirmed delete out before the next list", () => {
    const known = withDeleted(listed, "a");

    expect(shown(known)).toEqual(["b"]);
    expect(isGone(known, "a")).toBe(true);
    expect(isGone(known, "b")).toBe(false);
  });

  it("does not let a late list bring a deleted document back", () => {
    const late = withList(withDeleted(listed, "a"), [doc("a"), doc("b")]);

    expect(shown(late)).toEqual(["b"]);
    expect(isGone(late, "a")).toBe(true);
  });

  it("keeps every delete, not only the last", () => {
    const known = withDeleted(withDeleted(listed, "a"), "b");

    expect(shown(withList(known, [doc("a"), doc("b")]))).toEqual([]);
  });

  it("counts a document that left the list as gone, until it is back", () => {
    const without = withList(listed, [doc("b")]);

    expect(isGone(without, "a")).toBe(true);
    expect(isGone(withList(without, [doc("a"), doc("b")]), "a")).toBe(false);
  });

  it("does not count a document it never listed as gone", () => {
    expect(isGone(listed, "uploaded-in-another-tab")).toBe(false);
  });
});
