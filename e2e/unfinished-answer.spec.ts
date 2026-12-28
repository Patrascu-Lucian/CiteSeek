import type { Page } from "@playwright/test";

import { SLOW_STREAM_PORT } from "./ports";
import { type SignedIn, expect, test } from "./signed-in";

/** The chat route stores a conversation before its first answer. A refresh after
 * a failed one opened that empty conversation, and the question was gone. */
test("a first answer that fails keeps its question, and the retry", async ({
  page,
  signedIn,
}) => {
  const { sql, workspaceId, userId } = signedIn;

  await sql`
    insert into documents (workspace_id, filename, mime_type, size_bytes, status, content_text, chunk_count)
    values (${workspaceId}, 'handbook.pdf', 'application/pdf', 2048, 'ready', 'Grounded.', 1)`;
  await page.route("**/api/w/*/chat", async (route) => {
    await sql`
      insert into chats (workspace_id, user_id) values (${workspaceId}, ${userId})`;
    await route.fulfill({ status: 500 });
  });

  await page.goto(`/w/${workspaceId}`);
  const question = page.getByRole("textbox", { name: /ask a question/i });
  await expect(question).toBeEditable();
  await question.fill("How much leave?");
  await question.press("Enter");
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();

  // Long enough for a refresh to have come back.
  await page.waitForLoadState("networkidle");
  await expect(page.getByText("How much leave?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

/** A workspace of one document, on the slow server: on the other one an answer is
 * finished before anybody could act on it. */
async function askOnSlowServer(
  page: Page,
  { sql, workspaceId }: SignedIn,
  question: string,
) {
  const origin = `http://localhost:${String(SLOW_STREAM_PORT)}`;
  const stored = async () => {
    const [row] = await sql<{ documents: number; messages: number }[]>`
      select
        (select count(*)::int from documents
          where workspace_id = ${workspaceId} and status = 'ready') as documents,
        (select count(*)::int from messages join chats on chats.id = chat_id
          where workspace_id = ${workspaceId}) as messages`;
    return row;
  };

  await page.request.post(`${origin}/api/w/${workspaceId}/documents`, {
    multipart: {
      file: {
        name: "leave.md",
        mimeType: "text/markdown",
        buffer: Buffer.from("Annual leave is twenty-eight days."),
      },
    },
  });
  await expect.poll(stored).toEqual({ documents: 1, messages: 0 });

  await page.goto(`${origin}/w/${workspaceId}`);
  const box = page.getByRole("textbox", { name: /ask a question/i });
  await expect(box).toBeEditable();
  await box.fill(question);
  await box.press("Enter");
  await expect(page.locator("[data-answer-prose]")).toBeVisible();

  return { box, stored, chat: page.getByRole("region", { name: "Ask" }) };
}

/** The route goes on with an answer nobody is reading, and stores it. Back used to
 * show the conversation as it was before the question. */
for (const ending of ["left", "stopped, then left,"]) {
  test(`an answer ${ending} before its end is there on Back`, async ({
    page,
    signedIn,
  }) => {
    const question = "How much annual leave?";
    const { stored, chat } = await askOnSlowServer(page, signedIn, question);
    const stop = page.getByRole("button", { name: /^stop the answer$/i });
    if (ending === "left") await expect(stop).toBeVisible();
    else await stop.click();

    await page.getByRole("link", { name: "Usage" }).click();
    await expect(page).toHaveURL(/\/usage$/);
    await expect.poll(stored).toEqual({ documents: 1, messages: 2 });
    await page.goBack();

    await expect(chat.getByText(question)).toBeVisible();
    await expect(
      chat.getByRole("button", { name: /^Citation 1/ }),
    ).toBeVisible();
  });
}

/** Only then does the page learn that it has a conversation. */
test("the end of a first answer leaves the next question alone", async ({
  page,
  signedIn,
}) => {
  const first = "How much annual leave?";
  const next = "Is annual leave paid?";
  const { box, chat } = await askOnSlowServer(page, signedIn, first);
  await box.pressSequentially(next);

  // The refresh has arrived once the list names the conversation.
  await expect(page.getByRole("link", { name: first })).toBeVisible();
  await expect(box).toHaveValue(next);
  await expect(box).toBeFocused();

  await box.press("Enter");
  await expect(chat.getByRole("button", { name: /^Citation 1/ })).toHaveCount(
    2,
  );
  await expect(chat.getByText(first)).toBeVisible();
  await expect(chat.getByText(next)).toBeVisible();
});
