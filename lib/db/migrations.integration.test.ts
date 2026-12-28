import { readFileSync } from "node:fs";
import { join } from "node:path";

import type postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { fakeEmbedding } from "@/lib/ai/fake-embedder";
import { EMBEDDING_MODEL_ID } from "@/lib/ai/provider";
import { l2Normalize } from "@/lib/rag/vector";

import type { MessageCitation } from "./schema";
import { EMBEDDING_DIMENSIONS, createTestClient } from "./test-helpers";

/** A migration's statements as the migrator runs them, read from the file rather
 * than copied: a copy here would test itself. */
function statementsOf(file: string): string[] {
  return readFileSync(
    join(import.meta.dirname, "..", "..", "drizzle", file),
    "utf8",
  )
    .split("--> statement-breakpoint")
    .map((statement) =>
      statement
        .split("\n")
        .filter((line) => !line.startsWith("--"))
        .join("\n")
        .trim(),
    );
}

const relabel = statementsOf("0011_a_vector_records_its_model.sql").find(
  (statement) => statement.startsWith('UPDATE "chunks"'),
);
const migration0012 = statementsOf("0012_a_vector_and_its_model_together.sql");
const preflight = migration0012.find((statement) =>
  statement.startsWith("DO $$"),
);

const clearPassages = statementsOf(
  "0014_a_deleted_document_leaves_no_passages.sql",
).find((statement) => statement.startsWith('UPDATE "messages"'));

const { client } = createTestClient();

afterAll(() => client.end());

/* The statements run verbatim against temporary tables: Postgres resolves a name
   in the session's temporary schema first. Their rows, unlabeled vectors
   included, are gone at commit and never reach the real ones. */
const shadow = (sql: postgres.TransactionSql, table: string) =>
  sql.unsafe(
    `CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS) ON COMMIT DROP`,
  );

async function withShadowChunks<T>(
  rows: readonly { embedding: number[] | null; model?: string }[],
  run: (sql: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return client.begin(async (sql) => {
    await shadow(sql, "chunks");
    for (const [chunkIndex, row] of rows.entries()) {
      await sql`
        insert into chunks (document_id, workspace_id, chunk_index, content,
          char_start, char_end, embedding, embedding_model)
        values (gen_random_uuid(), gen_random_uuid(), ${chunkIndex}, 'chunk', 0, 5,
          ${row.embedding ? `[${row.embedding.join(",")}]` : null}::vector,
          ${row.model ?? null})`;
    }
    return run(sql);
  });
}

/** Mixed signs and no zeros, the shape measured on Gemini's vectors. */
const geminiShaped = Array.from(
  { length: EMBEDDING_DIMENSIONS },
  (_, i) => (((i * 7919) % 13) - 6.5) / 100,
);

/** Every component non-negative and most of them zero, by construction. */
const fakeShaped = l2Normalize(
  fakeEmbedding("Expenses are reimbursed within thirty days."),
);

/** Sign and sparsity disagree: either feature alone would label these, so neither may. */
const negativeWithZeros = [
  -1,
  ...new Array<number>(EMBEDDING_DIMENSIONS - 1).fill(0),
];
const positiveWithoutZeros = new Array<number>(EMBEDDING_DIMENSIONS).fill(
  1 / Math.sqrt(EMBEDDING_DIMENSIONS),
);

describe("migration 0011's relabel", () => {
  it("is in the migration file", () => {
    expect(relabel).toBeDefined();
  });

  it("labels a vector only when sign and sparsity agree, and only once", async () => {
    const rows = [
      geminiShaped,
      fakeShaped,
      negativeWithZeros,
      positiveWithoutZeros,
      null,
    ].map((embedding) => ({ embedding }));

    const { labels, again } = await withShadowChunks(rows, async (sql) => {
      await sql.unsafe(relabel!);
      const labeled = await sql<{ model: string | null }[]>`
        select embedding_model as model from chunks order by chunk_index`;
      // Only unlabeled vectors are read, and an ambiguous one is never written.
      const second = await sql.unsafe(relabel!);
      return { labels: labeled.map((row) => row.model), again: second.count };
    });

    expect(labels).toEqual([EMBEDDING_MODEL_ID, "fake", null, null, null]);
    expect(again).toBe(0);
  });
});

describe("migration 0012", () => {
  it("relabels with 0011's statement, verbatim", () => {
    expect(migration0012).toContain(relabel);
  });

  it("labels what it can, then lets a table through where every vector has its model", async () => {
    const rows = [
      { embedding: geminiShaped },
      { embedding: fakeShaped, model: "fake" },
      { embedding: null },
    ];

    await expect(
      withShadowChunks(rows, async (sql) => {
        await sql.unsafe(relabel!);
        await sql.unsafe(preflight!);
      }),
    ).resolves.toBeUndefined();
  });

  it("refuses, with a sentence, while a vector and its model still disagree", async () => {
    const rows = [{ embedding: positiveWithoutZeros }, { embedding: null }];

    await expect(
      withShadowChunks(rows, async (sql) => {
        await sql.unsafe(relabel!);
        await sql.unsafe(preflight!);
      }),
    ).rejects.toThrow(
      /^1 chunk\(s\) hold a vector without its model.*db:reembed/,
    );
  });
});

describe("migration 0014", () => {
  const KEPT = "00000000-0000-4000-8000-00000000000a";
  const GONE = "00000000-0000-4000-8000-00000000000b";

  const passageOf = (documentId: string, quote: string): MessageCitation => ({
    chunkId: "00000000-0000-4000-8000-000000000001",
    documentId,
    filename: "handbook.pdf",
    pageNumber: 3,
    charStart: 0,
    charEnd: 5,
    quote,
  });

  /** Runs the statement twice over messages holding these citations. */
  async function clearTwice(messages: readonly MessageCitation[][]) {
    return client.begin(async (sql) => {
      await shadow(sql, "documents");
      await shadow(sql, "messages");
      await sql`
        insert into documents (id, workspace_id, filename, mime_type, size_bytes)
        values (${KEPT}, gen_random_uuid(), 'kept.pdf', 'application/pdf', 1)`;
      for (const [position, citations] of messages.entries()) {
        await sql`
          insert into messages (chat_id, position, role, content, citations)
          values (gen_random_uuid(), ${position}, 'assistant', 'answer',
            ${JSON.stringify(citations)}::jsonb)`;
      }

      const first = await sql.unsafe(clearPassages!);
      const stored = await sql<{ citations: MessageCitation[] }[]>`
        select citations from messages order by position`;
      const second = await sql.unsafe(clearPassages!);

      return {
        citations: stored.map((message) => message.citations),
        changed: [first.count, second.count],
      };
    });
  }

  it("clears the passages of a document that is gone, and only once", async () => {
    const gone = passageOf(GONE, "gone");
    const kept = passageOf(KEPT, "kept");
    const last = passageOf(GONE, "last");

    expect(await clearTwice([[], [gone, kept, last], [kept]])).toEqual({
      citations: [
        [],
        [{ ...gone, quote: "" }, kept, { ...last, quote: "" }],
        [kept],
      ],
      changed: [1, 0],
    });
  });

  it("changes nothing in an empty table", async () => {
    expect(await clearTwice([])).toEqual({ citations: [], changed: [0, 0] });
  });
});
