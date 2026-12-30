import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createChatUnless, getOrCreateChat } from "@/lib/chats/queries";
import {
  sessions,
  usageEvents,
  users,
  verificationTokens,
} from "@/lib/db/schema";
import {
  PG_ERROR,
  cleanupTestRows,
  clearUsageEvents,
  clearVerificationTokens,
  createTestClient,
  createTestUser,
  createTestWorkspace,
  failureOf,
  overlap,
} from "@/lib/db/test-helpers";
import { createQueuedDocument, insertChunks } from "@/lib/documents/queries";

import { deleteUserAccount } from "./deletion";

const { client, db } = createTestClient();

beforeAll(async () => {
  await cleanupTestRows(db);
  await clearUsageEvents(db);
  await clearVerificationTokens(db);
});

beforeEach(async () => {
  await cleanupTestRows(db);
  await clearUsageEvents(db);
  await clearVerificationTokens(db);
});

afterAll(async () => {
  await cleanupTestRows(db);
  await clearUsageEvents(db);
  await clearVerificationTokens(db);
  await client.end();
});

describe("deleteUserAccount", () => {
  it("takes the usage records with it", async () => {
    // No cascade reaches `usage_events` — a deleted account kept its rows in
    // production while the privacy page promised otherwise.
    const { id: userId } = await createTestUser(db);

    await db.insert(usageEvents).values({
      actorType: "user",
      actorId: userId,
      kind: "chat",
      inputTokens: 100,
      outputTokens: 50,
    });

    expect(await deleteUserAccount(userId)).toBe(true);

    const remaining = await db
      .select({ id: usageEvents.id })
      .from(usageEvents)
      .where(eq(usageEvents.actorId, userId));

    expect(remaining).toEqual([]);
    expect(
      await db.select({ id: users.id }).from(users).where(eq(users.id, userId)),
    ).toEqual([]);
  });

  it("ends its sessions on every device", async () => {
    // The route clears the cookie only after this, and only of one browser.
    const { id: userId } = await createTestUser(db);
    const expires = new Date(Date.now() + 60_000);
    await db.insert(sessions).values([
      { sessionToken: randomUUID(), userId, expires },
      { sessionToken: randomUUID(), userId, expires },
    ]);

    expect(await deleteUserAccount(userId)).toBe(true);

    expect(
      await db.select().from(sessions).where(eq(sessions.userId, userId)),
    ).toEqual([]);
  });

  it("leaves another account's usage alone", async () => {
    // One statement scoped by actor, not a truncate — the rate limiter reads
    // these rows for everyone.
    const mine = (await createTestUser(db)).id;
    const theirs = (await createTestUser(db)).id;

    await db.insert(usageEvents).values([
      { actorType: "user", actorId: mine, kind: "chat", inputTokens: 1 },
      { actorType: "user", actorId: theirs, kind: "chat", inputTokens: 1 },
    ]);

    await deleteUserAccount(mine);

    expect(
      await db
        .select({ id: usageEvents.id })
        .from(usageEvents)
        .where(eq(usageEvents.actorId, theirs)),
    ).toHaveLength(1);
  });
});
describe("deleteUserAccount and the sign-in tokens", () => {
  const link = (identifier: string) =>
    db.insert(verificationTokens).values({
      identifier,
      token: `tok-${crypto.randomUUID()}`,
      expires: new Date(Date.now() + 600_000),
    });

  const tokensFor = (identifier: string) =>
    db
      .select({ token: verificationTokens.token })
      .from(verificationTokens)
      .where(eq(verificationTokens.identifier, identifier));

  it("takes the unspent links with it", async () => {
    // No foreign key reaches this table — the identifier is an address, because
    // no user exists when the first link is asked for. So nothing cascades, and
    // the privacy page promises deletion removes everything.
    const user = await createTestUser(db);
    const email = `erase-${user.id}@example.test`;
    await db.update(users).set({ email }).where(eq(users.id, user.id));
    await link(email);

    await deleteUserAccount(user.id);

    expect(await tokensFor(email)).toEqual([]);
  });

  it("matches an identifier that differs in case from the stored address", async () => {
    // Auth.js lowercases an identifier before storing it; an OAuth profile
    // supplies `users.email` untouched. Anyone who used GitHub before a link
    // has the two in different cases, and an exact match would leave a live
    // credential behind after erasure.
    const user = await createTestUser(db);
    const stored = `Erase-Mixed-${user.id}@Example.test`;
    await db.update(users).set({ email: stored }).where(eq(users.id, user.id));
    await link(stored.toLowerCase());

    await deleteUserAccount(user.id);

    expect(await tokensFor(stored.toLowerCase())).toEqual([]);
  });

  it("leaves another address's links alone", async () => {
    const mine = await createTestUser(db, "mine");
    const email = `erase-mine-${mine.id}@example.test`;
    const theirs = `erase-theirs-${mine.id}@example.test`;
    await db.update(users).set({ email }).where(eq(users.id, mine.id));
    await link(email);
    await link(theirs);

    await deleteUserAccount(mine.id);

    expect(await tokensFor(theirs)).toHaveLength(1);
    // Cleanup is `clearVerificationTokens` in `beforeEach`, not a last line here:
    // a failing assertion above would have leaked the row.
  });

  it("still deletes an account whose provider withheld an address", async () => {
    // GitHub can. `users.email` is nullable, and erasure must not depend on it.
    const user = await createTestUser(db);

    expect(await deleteUserAccount(user.id)).toBe(true);
  });
});

describe("deleteUserAccount and a write that overlaps it", () => {
  async function account() {
    const user = await createTestUser(db);
    const workspace = await createTestWorkspace(db, { ownerId: user.id });
    const document = await createQueuedDocument(workspace.id, {
      filename: "handbook.md",
      mimeType: "text/markdown",
      sizeBytes: 9,
    });

    return {
      userId: user.id,
      workspaceId: workspace.id,
      documentId: document.id,
    };
  }

  type Account = Awaited<ReturnType<typeof account>>;

  const WRITES: {
    name: string;
    table: string;
    write: (mine: Account) => Promise<unknown>;
  }[] = [
    {
      name: "New conversation",
      table: "chats",
      write: ({ workspaceId, userId }) =>
        createChatUnless(workspaceId, userId, () => null),
    },
    {
      name: "a first question",
      table: "chats",
      write: ({ workspaceId, userId }) => getOrCreateChat(workspaceId, userId),
    },
    {
      name: "passages being saved",
      table: "chunks",
      write: ({ workspaceId, documentId }) =>
        insertChunks(workspaceId, documentId, [
          {
            chunkIndex: 0,
            content: "A passage",
            charStart: 0,
            charEnd: 9,
            pageNumber: null,
          },
        ]),
    },
  ];

  it.each(WRITES)("lets $name finish first", async ({ table, write }) => {
    const mine = await account();

    const [, deleted] = await overlap(
      () => write(mine),
      () => deleteUserAccount(mine.userId),
      (sql) => sql`lock table ${sql(table)} in share mode`,
    );

    expect(deleted).toBe(true);
  });

  it.each(WRITES)("is not stopped by $name", async ({ write }) => {
    const mine = await account();

    const [deleted, refused] = await overlap(
      () => deleteUserAccount(mine.userId),
      () => failureOf(() => write(mine)),
      (sql) => sql`select 1 from users where id = ${mine.userId} for update`,
    );

    expect(deleted).toBe(true);
    expect(refused.code).toBe(PG_ERROR.foreignKeyViolation);
  });
});
