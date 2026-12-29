import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";

import { db } from "@/lib/db";
import { isUuid } from "@/lib/db/uuid";
import {
  type DocumentFailureReason,
  type DocumentPageSpan,
  type DocumentStatus,
  type EmbeddingModelId,
  chats,
  chunks,
  documents,
  messages,
  workspaces,
} from "@/lib/db/schema";
import { canRetry, readFailureReason } from "@/lib/rag/failure-reason";

/**
 * Every read and write of document data.
 *
 * **Each function takes a `workspaceId` and filters on it in SQL** — there is no
 * helper here that omits the scope, which is what makes tenant isolation
 * structural rather than conventional (ADR 007). Chunks inherit their scope
 * through their document, so chunk queries join to `documents` rather than
 * trusting a caller-supplied id.
 */

/** Documents stuck in `processing` longer than this are presumed dead. */
export const STALE_PROCESSING_MINUTES = 10;

export type DocumentSummary = {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  /** Null unless `status` is `failed`. */
  failureReason: DocumentFailureReason | null;
  canRetry: boolean;
  pageCount: number | null;
  chunkCount: number | null;
  embeddedChunkCount: number;
  createdAt: Date;
  updatedAt: Date;
};

/** `embeddedChunkCount` drives the processing progress bar — computed here rather
 * than a round trip per row. */
export async function listDocuments(
  workspaceId: string,
): Promise<DocumentSummary[]> {
  // LEFT JOIN, not a correlated subquery: inside a `sql` template Drizzle emits
  // column references unqualified, so the subquery compares a chunk's foreign key
  // to its own primary key and returns 0 forever. `count(embedding)` skips nulls.
  const rows = await db
    .select({
      id: documents.id,
      filename: documents.filename,
      mimeType: documents.mimeType,
      sizeBytes: documents.sizeBytes,
      status: documents.status,
      failureReason: documents.failureReason,
      hasText: sql<boolean>`${documents.contentText} is not null`,
      // The rows, not `chunk_count`: that is written before the insert it counts.
      storedChunks: sql<number>`count(${chunks.id})::int`,
      pageCount: documents.pageCount,
      chunkCount: documents.chunkCount,
      createdAt: documents.createdAt,
      updatedAt: documents.updatedAt,
      embeddedChunkCount: sql<number>`count(${chunks.embedding})::int`,
    })
    .from(documents)
    .leftJoin(chunks, eq(chunks.documentId, documents.id))
    .where(eq(documents.workspaceId, workspaceId))
    .groupBy(documents.id)
    .orderBy(desc(documents.createdAt));

  return rows.map(({ hasText, storedChunks, ...document }) => ({
    ...document,
    failureReason: readFailureReason(document),
    canRetry: canRetry({
      status: document.status,
      hasText,
      chunks: storedChunks,
    }),
  }));
}

/** Every row, whatever its status. A `ready`-only count is bypassable —
 * `createQueuedDocument` inserts before extraction, so concurrent uploads would
 * all pass at zero. `failed` rides along so the refusal can name what to delete. */
export async function countDocuments(
  workspaceId: string,
): Promise<{ total: number; failed: number }> {
  const [row] = await db
    .select({
      total: count(),
      failed: sql<number>`count(*) filter (where ${documents.status} = 'failed')::int`,
    })
    .from(documents)
    .where(eq(documents.workspaceId, workspaceId));

  return { total: row?.total ?? 0, failed: row?.failed ?? 0 };
}

/** Extracted text, which is what ADR 009 says the product keeps. Not chunk
 * count — halving the chunk target in Milestone 2 would have halved every
 * reader's allowance with it. */
export async function sumExtractedCharacters(
  workspaceId: string,
): Promise<number> {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(length(${documents.contentText})), 0)::int`,
    })
    .from(documents)
    .where(eq(documents.workspaceId, workspaceId));

  return row?.total ?? 0;
}

export async function findDocumentInWorkspace(
  workspaceId: string,
  documentId: string,
) {
  if (!isUuid(documentId)) return null;

  const [document] = await db
    .select()
    .from(documents)
    .where(
      and(eq(documents.id, documentId), eq(documents.workspaceId, workspaceId)),
    )
    .limit(1);

  return document ?? null;
}

/** What the caps count, read under the lock rather than before it. */
export type WorkspaceHoldings = {
  documents: number;
  failedDocuments: number;
  characters: number;
};

/**
 * The insert, admitted against a count nothing can change underneath it: two
 * uploads at 2 of 3 otherwise both read 2 and both write, which is exactly what
 * the dropzone's multi-file selection does. `for update` on the workspace row
 * serializes one workspace and leaves the rest alone.
 *
 * `refuse` returns the reason rather than a boolean, keeping policy in the route
 * beside the copy that explains it.
 */
export async function createQueuedDocumentUnless<Refusal>(
  workspaceId: string,
  input: { filename: string; mimeType: string; sizeBytes: number },
  refuse: (holdings: WorkspaceHoldings) => Refusal | null,
): Promise<
  | {
      admitted: true;
      document: Awaited<ReturnType<typeof createQueuedDocument>>;
    }
  | { admitted: false; refusal: Refusal; holdings: WorkspaceHoldings }
> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select 1 from ${workspaces} where ${workspaces.id} = ${workspaceId} for update`,
    );

    const [row] = await tx
      .select({
        documents: count(),
        failedDocuments: sql<number>`count(*) filter (where ${documents.status} = 'failed')::int`,
        characters: sql<number>`coalesce(sum(length(${documents.contentText})), 0)::int`,
      })
      .from(documents)
      .where(eq(documents.workspaceId, workspaceId));

    const holdings: WorkspaceHoldings = {
      documents: row?.documents ?? 0,
      failedDocuments: row?.failedDocuments ?? 0,
      characters: row?.characters ?? 0,
    };

    const refusal = refuse(holdings);
    if (refusal !== null) return { admitted: false, refusal, holdings };

    const [document] = await tx
      .insert(documents)
      .values({ ...input, workspaceId, status: "queued" })
      .returning({
        id: documents.id,
        workspaceId: documents.workspaceId,
        filename: documents.filename,
        mimeType: documents.mimeType,
        sizeBytes: documents.sizeBytes,
        status: documents.status,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
      });

    return { admitted: true, document: document! };
  });
}

/** **Fixtures only** — production admits through `createQueuedDocumentUnless`,
 * so a call added here would insert past the plan cap.
 *
 * Explicit columns in both `.returning()`s: a bare one asks for every column the
 * *schema* declares, which failed against a database missing migration 0001. */
export async function createQueuedDocument(
  workspaceId: string,
  input: { filename: string; mimeType: string; sizeBytes: number },
) {
  const [document] = await db
    .insert(documents)
    .values({ ...input, workspaceId, status: "queued" })
    .returning({
      id: documents.id,
      workspaceId: documents.workspaceId,
      filename: documents.filename,
      mimeType: documents.mimeType,
      sizeBytes: documents.sizeBytes,
      status: documents.status,
      createdAt: documents.createdAt,
      updatedAt: documents.updatedAt,
    });

  return document!;
}

/** `updatedAt` uses `now()`, never a JS `Date`: the column defaults to Postgres'
 * clock, and mixing two machines' clocks let an update predate its own insert —
 * 23 ms of skew observed against Neon. The stale-processing watchdog compares
 * these, so backwards movement is a correctness bug. */
export async function updateDocument(
  workspaceId: string,
  documentId: string,
  patch: {
    status?: DocumentStatus;
    error?: string | null;
    failureReason?: DocumentFailureReason | null;
    contentText?: string | null;
    pageSpans?: DocumentPageSpan[] | null;
    pageCount?: number | null;
    chunkCount?: number | null;
  },
) {
  const [updated] = await db
    .update(documents)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(
      and(eq(documents.id, documentId), eq(documents.workspaceId, workspaceId)),
    )
    .returning();

  return updated ?? null;
}

export async function deleteDocumentInWorkspace(
  workspaceId: string,
  documentId: string,
): Promise<boolean> {
  if (!isUuid(documentId)) return false;

  return db.transaction(async (tx) => {
    // Chunks go with it via ON DELETE CASCADE. Deletion has to be real: the
    // embeddings are gone too, not merely unreferenced.
    const [deleted] = await tx
      .delete(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.workspaceId, workspaceId),
        ),
      )
      .returning({ id: documents.id });

    if (!deleted) return false;

    // In id order, or two deletes at once deadlock on the answers that used both
    // documents (ADR 068).
    await tx
      .select({ id: chats.id })
      .from(chats)
      .where(eq(chats.workspaceId, workspaceId))
      .orderBy(chats.id)
      .for("no key update");

    // The copies in saved answers, which no cascade reaches. Its own statement:
    // one CTE with the delete would miss an answer the delete waited for
    // (ADR 068).
    await tx
      .update(messages)
      .set({
        citations: sql`(
          select jsonb_agg(
            case when cited ->> 'documentId' = ${deleted.id}
              then jsonb_set(cited, '{quote}', '""')
              else cited
            end order by marker
          )
          from jsonb_array_elements(${messages.citations})
            with ordinality as _(cited, marker)
        )`,
      })
      .from(chats)
      .where(
        and(
          eq(messages.chatId, chats.id),
          eq(chats.workspaceId, workspaceId),
          sql`${messages.citations} @> ${JSON.stringify([{ documentId: deleted.id }])}::jsonb`,
        ),
      );

    return true;
  });
}

export type NewChunkInput = {
  chunkIndex: number;
  content: string;
  charStart: number;
  charEnd: number;
  pageNumber: number | null;
};

/** Verifies the document belongs to the workspace first, or a guessed id attaches
 * chunks to someone else's document. */
export async function insertChunks(
  workspaceId: string,
  documentId: string,
  rows: readonly NewChunkInput[],
) {
  if (rows.length === 0) return [];

  const document = await findDocumentInWorkspace(workspaceId, documentId);
  if (!document) return [];

  return db.transaction(async (tx) => {
    // Before the insert, whose foreign keys lock the document and then the workspace.
    // An account's deletion goes the other way, and the two deadlock (ADR 068).
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("key share");

    return tx
      .insert(chunks)
      .values(rows.map((row) => ({ ...row, documentId, workspaceId })))
      .returning({ id: chunks.id, chunkIndex: chunks.chunkIndex });
  });
}

/** What makes retry resume rather than restart: already-embedded chunks are
 * skipped, so a retry costs only the remainder of the quota. */
export async function listUnembeddedChunks(
  workspaceId: string,
  documentId: string,
  limit = 100,
) {
  return db
    .select({
      id: chunks.id,
      content: chunks.content,
      chunkIndex: chunks.chunkIndex,
    })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(
      and(
        eq(chunks.documentId, documentId),
        eq(documents.workspaceId, workspaceId),
        isNull(chunks.embedding),
      ),
    )
    .orderBy(asc(chunks.chunkIndex))
    .limit(limit);
}

export async function setChunkEmbeddings(
  workspaceId: string,
  documentId: string,
  updates: readonly { id: string; embedding: number[] }[],
  model: EmbeddingModelId,
): Promise<number> {
  if (updates.length === 0) return 0;

  // One statement, not one per chunk: the cost was a round trip each, so 600 for
  // a document at the ceiling.
  const rows = updates.map(
    (update) =>
      sql`(${update.id}::uuid, ${JSON.stringify(update.embedding)}::vector)`,
  );

  return db.transaction(async (tx) => {
    // The document first, as a delete does. The two can take its chunks in
    // different orders, and deadlock (ADR 068).
    const [document] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.workspaceId, workspaceId),
        ),
      )
      .for("key share");

    if (!document) return 0;

    // A foreign id joins on `v.id` and then fails `document_id`, so it is dropped
    // by the join rather than by a set built from a preceding SELECT. `workspace_id`
    // is deliberately not the predicate here: it is denormalized (ADR 026) and can
    // drift, so the workspace check above stays on `documents`.
    const written = await tx.execute(sql`
      UPDATE ${chunks}
      SET ${sql.identifier("embedding")} = v.embedding,
        ${sql.identifier("embedding_model")} = ${model}
      FROM (VALUES ${sql.join(rows, sql`, `)}) AS v(id, embedding)
      WHERE ${chunks.id} = v.id AND ${chunks.documentId} = ${documentId}
      RETURNING ${chunks.id}
    `);

    return written.length;
  });
}

/** Embedded chunks per model, `null` for a vector stored before its model was. A
 * chunk with no embedding cannot be retrieved, so a document still processing is
 * not counted. For the empty branch only, to tell "nothing indexed", "nothing
 * from this model" and "nothing matched" apart. */
export async function countEmbeddedChunksByModel(workspaceId: string) {
  return db
    .select({ model: chunks.embeddingModel, chunks: count() })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(
      and(eq(documents.workspaceId, workspaceId), isNotNull(chunks.embedding)),
    )
    .groupBy(chunks.embeddingModel);
}

/** What `db:reembed --apply` replaces in place: vectors `model` did not write,
 * unlabeled ones included. Not chunks with no vector — those are ingestion's,
 * whose own query never selects an embedded chunk (ADR 062). */
export async function listChunksFromOtherModels(
  workspaceId: string,
  documentId: string,
  model: EmbeddingModelId,
  limit: number,
) {
  return db
    .select({ id: chunks.id, content: chunks.content })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(
      and(
        eq(chunks.documentId, documentId),
        eq(documents.workspaceId, workspaceId),
        isNotNull(chunks.embedding),
        or(isNull(chunks.embeddingModel), ne(chunks.embeddingModel, model)),
      ),
    )
    .orderBy(asc(chunks.chunkIndex))
    .limit(limit);
}

export async function countChunks(workspaceId: string, documentId: string) {
  const [row] = await db
    .select({ total: count() })
    .from(chunks)
    .innerJoin(documents, eq(chunks.documentId, documents.id))
    .where(
      and(
        eq(chunks.documentId, documentId),
        eq(documents.workspaceId, workspaceId),
      ),
    );

  return row?.total ?? 0;
}

/** `after()` runs inside the invocation, so a timeout leaves a document in
 * `processing` forever. Called from the list endpoint — looking at a stuck
 * document unsticks it. Global rather than scoped: it reads nothing back.
 *
 * Skips a document another writer holds. Waiting for it with others already
 * locked deadlocked with an account's delete (ADR 068). */
export async function failStaleProcessing(): Promise<number> {
  // The cutoff is computed by Postgres too. Deriving it from `Date.now()` would
  // compare the app's clock against timestamps written by the database's, and
  // the skew between them is exactly what this comparison must not depend on.
  const failed = await db
    .update(documents)
    .set({
      status: "failed",
      error:
        "Processing stopped unexpectedly and did not finish. Try uploading this document again.",
      failureReason: "interrupted",
      updatedAt: sql`now()`,
    })
    .where(
      inArray(
        documents.id,
        db
          .select({ id: documents.id })
          .from(documents)
          .where(
            and(
              eq(documents.status, "processing"),
              lt(
                documents.updatedAt,
                sql`now() - make_interval(mins => ${STALE_PROCESSING_MINUTES})`,
              ),
            ),
          )
          .for("no key update", { skipLocked: true }),
      ),
    )
    .returning({ id: documents.id });

  return failed.length;
}
