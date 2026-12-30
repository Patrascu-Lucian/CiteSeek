import type { Page } from "@playwright/test";

import { hydrated } from "./hydration";
import { expect, signInToAnotherAccount, test } from "./signed-in";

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

  const second = await signInToAnotherAccount(signedIn);

  await deleteTheAccountShown(page);

  await expect(page.getByRole("alertdialog").getByRole("alert")).toContainText(
    /signed in to another account now/i,
  );
  expect(
    await sql`select id from users where id in ${sql([userId, second])}`,
  ).toHaveLength(2);

  await sql`delete from users where id = ${second}`;
});
