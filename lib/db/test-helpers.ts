import { drizzle } from "drizzle-orm/postgres-js";
import { eq, like } from "drizzle-orm";
import postgres from "postgres";
import { expect, vi } from "vitest";

import * as schema from "./schema";
import { usageEvents, users, verificationTokens, workspaces } from "./schema";

/** Integration suites write to a real database, so rows are prefixed and removed.
 * A suite inventing its own prefix leaves rows the next run depends on. */

export const TEST_PREFIX = "__integration_test__";

export const EMBEDDING_DIMENSIONS = 768;

/** Asserted instead of message text: Drizzle wraps driver errors and both layers'
 * wording can change between releases. The code is wire protocol. */
export const PG_ERROR = {
  dataException: "22000",
  notNullViolation: "23502",
  foreignKeyViolation: "23503",
  uniqueViolation: "23505",
} as const;

export function createTestClient() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      "DATABASE_URL must be set to run integration tests. See .env.example.",
    );
  }

  const client = postgres(connectionString, { max: 1 });
  return { client, db: drizzle(client, { schema }) };
}

export type TestDatabase = ReturnType<typeof createTestClient>["db"];

/** Workspaces cascade to documents and chunks; users to workspaces, accounts and
 * sessions. */
export async function cleanupTestRows(db: TestDatabase): Promise<void> {
  await db.delete(users).where(like(users.name, `${TEST_PREFIX}%`));
  await db.delete(workspaces).where(like(workspaces.name, `${TEST_PREFIX}%`));
}

/** Not covered by `cleanupTestRows`: usage rows carry no workspace, so no prefix
 * and no cascade. The global-cap query reads *every* row, so a leftover is a
 * wrong answer rather than noise. */
export async function clearUsageEvents(db: TestDatabase): Promise<void> {
  await db.delete(usageEvents);
}

/** Also uncovered by `cleanupTestRows`: the identifier is an address, so there is
 * no prefixed name to match and no user to cascade from. Scoped to the domain the
 * suites use, because a leaked row here is an email address. */
export async function clearVerificationTokens(db: TestDatabase): Promise<void> {
  await db
    .delete(verificationTokens)
    .where(like(verificationTokens.identifier, "%@example.test"));
}

/** Throws if the operation unexpectedly succeeds, so a silently-passing constraint
 * test cannot masquerade as a green one. */
export async function failureOf(
  operation: () => Promise<unknown>,
): Promise<{ code?: string; message: string }> {
  try {
    await operation();
  } catch (error) {
    const driverError = (error as { cause?: unknown }).cause ?? error;
    return {
      code: (driverError as { code?: string }).code,
      message: (driverError as { message?: string }).message ?? String(error),
    };
  }
  throw new Error("Expected the operation to fail, but it succeeded.");
}

/** Resolves once this many connections wait for a lock. */
export async function blocked(count: number) {
  const { client: observer } = createTestClient();
  await vi
    .waitFor(
      async () => {
        const [row] = await observer<{ total: number }[]>`
          select count(*)::int as total from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`;
        expect(row!.total).toBe(count);
      },
      { timeout: 10_000, interval: 20 },
    )
    .finally(() => observer.end());
}

/** Two writes that overlap for certain: each runs on a connection of its own until
 * what `hold` locked, or the other write, stops it, with the row locks it took on
 * the way. */
export async function overlap<A, B>(
  first: () => Promise<A>,
  second: () => Promise<B>,
  hold = (sql: postgres.TransactionSql): PromiseLike<unknown> =>
    sql`lock table messages in share mode`,
) {
  const { client: holder } = createTestClient();
  const writes: Promise<unknown>[] = [];
  return holder
    .begin(async (sql) => {
      await hold(sql);
      const one = first();
      writes.push(one);
      await blocked(1);
      const two = second();
      writes.push(two);
      await blocked(2);
      return { one, two };
    })
    .then(({ one, two }) => Promise.all([one, two]))
    .finally(async () => {
      // Or a failed test leaves them running into the next one's clean-up.
      await Promise.allSettled(writes);
      await holder.end();
    });
}

/** A deterministic unit vector, so cosine distances are exactly predictable. */
export function unitVector(hotIndex: number): number[] {
  const values = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  values[hotIndex] = 1;
  return values;
}

export async function createTestUser(db: TestDatabase, label = "user") {
  const [user] = await db
    .insert(users)
    .values({ name: `${TEST_PREFIX}${label}` })
    .returning();

  return user!;
}

export async function createTestWorkspace(
  db: TestDatabase,
  options: { ownerId?: string; label?: string; isDemo?: boolean } = {},
) {
  const [workspace] = await db
    .insert(workspaces)
    .values({
      name: `${TEST_PREFIX}${options.label ?? "workspace"}`,
      ownerId: options.ownerId ?? null,
      isDemo: options.isDemo ?? false,
    })
    .returning();

  return workspace!;
}

/** Takes whichever demo is already there rather than inserting a second:
 * `workspaces_single_demo_idx` permits exactly one. Chats and documents cascade
 * from the test *user*, so a borrowed demo is left as it was found. */
export async function findOrCreateDemoWorkspace(db: TestDatabase) {
  const [existing] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.isDemo, true))
    .limit(1);

  return existing ?? createTestWorkspace(db, { label: "demo", isDemo: true });
}
