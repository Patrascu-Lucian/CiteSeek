import type { Page } from "@playwright/test";

import { hydrated } from "./hydration";
import { expect, test } from "./signed-in";

async function openAccountPage(page: Page) {
  await page.goto("/account");
  await hydrated(page, 'main [data-slot="alert-dialog-trigger"]');
}

async function deleteTheAccountShown(page: Page) {
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("textbox", { name: /to confirm/i }).fill("delete");
  await page.getByRole("button", { name: "Delete my account" }).click();
}

test("a deleted account is gone, and its session with it", async ({
  page,
  signedIn,
}) => {
  const { sql, userId } = signedIn;
  await openAccountPage(page);

  await deleteTheAccountShown(page);

  await expect(page).toHaveURL(/\/$/);
  expect(await sql`select id from users where id = ${userId}`).toHaveLength(0);
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a page older than the session deletes neither account", async ({
  page,
  signedIn,
}) => {
  const { sql, userId } = signedIn;
  await openAccountPage(page);

  // What signing in to a second account in another tab leaves this page with.
  const [second] = await sql<{ id: string }[]>`
    insert into users (name, email)
    values ('Second', ${`${crypto.randomUUID()}@example.test`})
    returning id`;
  await sql`update sessions set user_id = ${second!.id} where user_id = ${userId}`;

  await deleteTheAccountShown(page);

  await expect(page.getByRole("alertdialog").getByRole("alert")).toContainText(
    /signed in to another account now/i,
  );
  expect(
    await sql`select id from users where id in ${sql([userId, second!.id])}`,
  ).toHaveLength(2);

  await sql`delete from users where id = ${second!.id}`;
});
