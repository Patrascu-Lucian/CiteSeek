import { describe, expect, it } from "vitest";

import { DOCUMENT_NOT_FOUND, isDocumentNotFound } from "./not-found";

describe("isDocumentNotFound", () => {
  it("knows the document routes' own answer", async () => {
    const response = Response.json(DOCUMENT_NOT_FOUND, { status: 404 });

    await expect(isDocumentNotFound(response)).resolves.toBe(true);
  });

  it.each([
    ["the workspace's", JSON.stringify({ error: "Workspace not found." })],
    ["an HTML page's", "<!DOCTYPE html>"],
    ["an empty", "null"],
  ])("does not take %s 404 for it", async (_whose, body) => {
    const response = new Response(body, { status: 404 });

    await expect(isDocumentNotFound(response)).resolves.toBe(false);
  });

  it("leaves the body of any other answer for the caller to read", async () => {
    const response = Response.json({ document: { contentText: "Grounded." } });

    await expect(isDocumentNotFound(response)).resolves.toBe(false);
    expect(response.bodyUsed).toBe(false);
  });
});
