import { join } from "node:path";

import { violationsOn } from "./axe";
import { hydrated } from "./hydration";
import { expect, test } from "./signed-in";

const UPLOAD_INPUT = 'input[type="file"]';
const FIXTURES = join(import.meta.dirname, "..", "lib", "rag", "__fixtures__");

test("a PDF with no text says it needs OCR, and offers no retry", async ({
  page,
  signedIn,
}) => {
  await page.goto(`/w/${signedIn.workspaceId}`);
  await hydrated(page, UPLOAD_INPUT);
  await page.locator(UPLOAD_INPUT).setInputFiles(join(FIXTURES, "blank.pdf"));

  const row = page.getByRole("listitem").filter({ hasText: "blank.pdf" });
  // Ingestion runs after the upload's response, and the list polls every 2 s.
  await expect(
    row.getByText(/no text could be read from this file/i),
  ).toBeVisible({ timeout: 15_000 });
  await expect(row.getByText("Failed")).toBeVisible();
  await expect(row.getByRole("button", { name: /retry/i })).toHaveCount(0);
  expect(await violationsOn(page)).toEqual([]);
});

test("a delete that never reaches the server keeps the document, and says so", async ({
  page,
  signedIn,
}) => {
  await signedIn.sql`
    insert into documents (workspace_id, filename, mime_type, size_bytes, status, content_text, chunk_count)
    values (${signedIn.workspaceId}, 'handbook.pdf', 'application/pdf', 2048, 'ready', 'Grounded.', 1)`;
  await page.route("**/api/w/*/documents/*", (route) =>
    route.request().method() === "DELETE" ? route.abort() : route.continue(),
  );

  await page.goto(`/w/${signedIn.workspaceId}`);
  await hydrated(page, UPLOAD_INPUT);
  await page.getByRole("button", { name: "Delete handbook.pdf" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click();

  await expect(
    page.getByText("Could not reach the server, so nothing was deleted."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Delete handbook.pdf" }),
  ).toBeFocused();
  expect(await violationsOn(page)).toEqual([]);
});

// Back restores the workspace as Next last rendered it, not as the page left it.
test("Back lists a new document, and not a deleted one", async ({
  page,
  signedIn,
}) => {
  await signedIn.sql`
    insert into documents (workspace_id, filename, mime_type, size_bytes, status, content_text, chunk_count)
    values (${signedIn.workspaceId}, 'handbook.pdf', 'application/pdf', 2048, 'ready', 'Grounded.', 1)`;
  const row = (filename: string) =>
    page.getByRole("listitem").filter({ hasText: filename });

  async function awayAndBack() {
    await page.getByRole("link", { name: "Usage" }).click();
    await expect(page).toHaveURL(/\/usage$/);
    await page.goBack();
    await expect(
      page.getByRole("heading", { name: "Documents", exact: true }),
    ).toBeVisible();
  }

  await page.goto(`/w/${signedIn.workspaceId}`);
  await hydrated(page, UPLOAD_INPUT);
  await page.locator(UPLOAD_INPUT).setInputFiles({
    name: "notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("Receipts are due by Friday."),
  });
  await expect(row("notes.md")).toBeVisible();
  await awayAndBack();
  await expect(row("notes.md")).toBeVisible();

  await page.getByRole("button", { name: "Delete handbook.pdf" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(row("handbook.pdf")).toHaveCount(0);
  await awayAndBack();
  await expect(row("notes.md")).toBeVisible();
  await expect(row("handbook.pdf")).toHaveCount(0);
});

test("a document deleted while it is open says so, and the keyboard keeps its place", async ({
  page,
  signedIn,
}) => {
  await signedIn.sql`
    insert into documents (workspace_id, filename, mime_type, size_bytes, status, content_text, chunk_count)
    values (${signedIn.workspaceId}, 'handbook.pdf', 'application/pdf', 2048, 'ready', 'Grounded.', 1)`;

  await page.goto(`/w/${signedIn.workspaceId}`);
  await hydrated(page, UPLOAD_INPUT);
  await page.getByRole("button", { name: "handbook.pdf", exact: true }).click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByText("Grounded.")).toBeVisible();

  // By keyboard: at this width the open panel covers the row's buttons.
  await page.getByRole("button", { name: "Delete handbook.pdf" }).focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .focus();
  await page.keyboard.press("Enter");

  await expect(
    panel.getByText("This document has been deleted."),
  ).toBeVisible();
  await expect(panel.getByText("Grounded.")).toHaveCount(0);
  await expect(page.getByText("handbook.pdf was deleted.")).toBeAttached();
  await expect(
    page.getByRole("heading", { name: "Documents", exact: true }),
  ).toBeFocused();
  expect(await violationsOn(page)).toEqual([]);
});
