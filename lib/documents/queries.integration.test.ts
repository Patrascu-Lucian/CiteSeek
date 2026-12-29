import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  type MessageCitation,
  chats,
  chunks,
  documents,
  messages,
} from "@/lib/db/schema";
import { sqlStateOf } from "@/lib/db/sql-state";
import {
  cleanupTestRows,
  createTestClient,
  createTestUser,
  createTestWorkspace,
  overlap,
  unitVector,
} from "@/lib/db/test-helpers";
import {
  countChunks,
  countEmbeddedChunksByModel,
  createQueuedDocument,
  createQueuedDocumentUnless,
  deleteDocumentInWorkspace,
  failStaleProcessing,
  findDocumentInWorkspace,
  insertChunks,
  listChunksFromOtherModels,
  listDocuments,
  listUnembeddedChunks,
  setChunkEmbeddings,
  updateDocument,
} from "./queries";
import { deleteUserAccount } from "@/lib/users/deletion";

const { client, db } = createTestClient();

beforeAll(() => cleanupTestRows(db));
afterAll(async () => {
  await cleanupTestRows(db);
  await client.end();
});

async function seedDocument(workspaceId: string, filename = "handbook.pdf") {
  return createQueuedDocument(workspaceId, {
    filename,
    mimeType: "application/pdf",
    sizeBytes: 2048,
  });
}

const CHUNK = {
  chunkIndex: 0,
  content: "Retrieval grounds answers in sources.",
  charStart: 0,
  charEnd: 37,
  pageNumber: 1,
};

describe("document lifecycle", () => {
  it("creates a document in the queued state", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);

    expect(document.status).toBe("queued");
    expect(document.workspaceId).toBe(workspace.id);

    // Read it back rather than inspecting the insert's return value: the insert
    // deliberately returns only the columns it is asked for, so that unrelated
    // schema drift cannot break the upload path. What matters is the stored
    // state — a queued document has no extracted text yet.
    const stored = await findDocumentInWorkspace(workspace.id, document.id);
    expect(stored!.contentText).toBeNull();
    expect(stored!.pageSpans).toBeNull();
  });

  it("stores extracted text and page spans", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);

    const updated = await updateDocument(workspace.id, document.id, {
      status: "ready",
      contentText: "Page one text\n\nPage two text",
      pageSpans: [
        { pageNumber: 1, charStart: 0, charEnd: 13 },
        { pageNumber: 2, charStart: 15, charEnd: 28 },
      ],
      pageCount: 2,
      chunkCount: 2,
    });

    expect(updated?.status).toBe("ready");
    expect(updated?.pageSpans).toHaveLength(2);
    // The invariant citations depend on, checked through a real jsonb round trip.
    expect(
      updated!.contentText!.slice(
        updated!.pageSpans![1]!.charStart,
        updated!.pageSpans![1]!.charEnd,
      ),
    ).toBe("Page two text");
  });

  it("advances updatedAt on every write", async () => {
    // The stale-processing watchdog reads this. A timestamp that never moves
    // would get a working document marked dead.
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);

    await new Promise((resolve) => setTimeout(resolve, 10));
    const updated = await updateDocument(workspace.id, document.id, {
      status: "processing",
    });

    expect(updated!.updatedAt.getTime()).toBeGreaterThan(
      document.updatedAt.getTime(),
    );
  });

  it("reports embedded chunk progress", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);

    await insertChunks(workspace.id, document.id, [
      CHUNK,
      { ...CHUNK, chunkIndex: 1, charStart: 40, charEnd: 60 },
    ]);

    const before = await listDocuments(workspace.id);
    expect(before[0]!.embeddedChunkCount).toBe(0);

    const pending = await listUnembeddedChunks(workspace.id, document.id);
    await setChunkEmbeddings(
      workspace.id,
      document.id,
      [{ id: pending[0]!.id, embedding: unitVector(0) }],
      "fake",
    );

    const after = await listDocuments(workspace.id);
    expect(after[0]!.embeddedChunkCount).toBe(1);
  });

  it("attributes chunk counts to the right document", async () => {
    // The assertion that catches a count which is structurally broken rather
    // than merely zero. An earlier correlated-subquery version returned 0 for
    // every document, and a test expecting 0 passed for entirely the wrong
    // reason. Two documents with *different* counts cannot both be satisfied by
    // a bug.
    const workspace = await createTestWorkspace(db);
    const [first, second] = await Promise.all([
      seedDocument(workspace.id, "one.pdf"),
      seedDocument(workspace.id, "two.pdf"),
    ]);

    await insertChunks(workspace.id, first.id, [CHUNK]);
    await insertChunks(workspace.id, second.id, [
      CHUNK,
      { ...CHUNK, chunkIndex: 1, charStart: 40, charEnd: 60 },
      { ...CHUNK, chunkIndex: 2, charStart: 70, charEnd: 90 },
    ]);

    // Embed one chunk of the first document, two of the second.
    const firstPending = await listUnembeddedChunks(workspace.id, first.id);
    await setChunkEmbeddings(
      workspace.id,
      first.id,
      [{ id: firstPending[0]!.id, embedding: unitVector(0) }],
      "fake",
    );

    const secondPending = await listUnembeddedChunks(workspace.id, second.id);
    await setChunkEmbeddings(
      workspace.id,
      second.id,
      [
        { id: secondPending[0]!.id, embedding: unitVector(1) },
        { id: secondPending[1]!.id, embedding: unitVector(2) },
      ],
      "fake",
    );

    const listed = await listDocuments(workspace.id);
    const byName = new Map(listed.map((d) => [d.filename, d]));

    expect(byName.get("one.pdf")!.embeddedChunkCount).toBe(1);
    expect(byName.get("two.pdf")!.embeddedChunkCount).toBe(2);
  });

  it("reports zero for a document with no chunks at all", async () => {
    // LEFT JOIN, not INNER: a queued document must still appear in the list.
    const workspace = await createTestWorkspace(db);
    await seedDocument(workspace.id, "empty.pdf");

    const listed = await listDocuments(workspace.id);

    expect(listed).toHaveLength(1);
    expect(listed[0]!.embeddedChunkCount).toBe(0);
  });

  it("offers a retry only to a failed document with text and stored passages", async () => {
    const workspace = await createTestWorkspace(db);
    const text = { status: "failed", contentText: CHUNK.content } as const;
    const resumable = await seedDocument(workspace.id, "resumable.pdf");
    await updateDocument(workspace.id, resumable.id, text);
    await insertChunks(workspace.id, resumable.id, [CHUNK]);
    // Text stored and the chunk insert never landed, though `chunk_count` says 1.
    const noPassages = await seedDocument(workspace.id, "no-passages.pdf");
    await updateDocument(workspace.id, noPassages.id, {
      ...text,
      chunkCount: 1,
    });
    const unread = await seedDocument(workspace.id, "unread.pdf");
    await updateDocument(workspace.id, unread.id, { status: "failed" });

    const listed = await listDocuments(workspace.id);

    expect(
      Object.fromEntries(listed.map((d) => [d.filename, d.canRetry])),
    ).toEqual({
      "resumable.pdf": true,
      "no-passages.pdf": false,
      "unread.pdf": false,
    });
  });

  it("reads a reason only while failed, and a failure without one as unknown", async () => {
    const workspace = await createTestWorkspace(db);
    const scan = await seedDocument(workspace.id, "scan.pdf");
    await updateDocument(workspace.id, scan.id, {
      status: "failed",
      failureReason: "no_text",
    });
    const older = await seedDocument(workspace.id, "older.pdf");
    await updateDocument(workspace.id, older.id, { status: "failed" });
    const recovered = await seedDocument(workspace.id, "recovered.pdf");
    await updateDocument(workspace.id, recovered.id, {
      status: "ready",
      failureReason: "interrupted",
    });

    const listed = await listDocuments(workspace.id);

    expect(
      Object.fromEntries(listed.map((d) => [d.filename, d.failureReason])),
    ).toEqual({
      "scan.pdf": "no_text",
      "older.pdf": "unknown",
      "recovered.pdf": null,
    });
  });

  it("lists only unembedded chunks, so retry resumes rather than restarts", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);

    await insertChunks(workspace.id, document.id, [
      CHUNK,
      { ...CHUNK, chunkIndex: 1, charStart: 40, charEnd: 60 },
      { ...CHUNK, chunkIndex: 2, charStart: 70, charEnd: 90 },
    ]);

    const all = await listUnembeddedChunks(workspace.id, document.id);
    expect(all).toHaveLength(3);

    await setChunkEmbeddings(
      workspace.id,
      document.id,
      [{ id: all[0]!.id, embedding: unitVector(1) }],
      "fake",
    );

    const remaining = await listUnembeddedChunks(workspace.id, document.id);
    expect(remaining).toHaveLength(2);
    expect(remaining.map((c) => c.chunkIndex)).toEqual([1, 2]);
  });

  it("records the model in the same write as the vector", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);
    await insertChunks(workspace.id, document.id, [CHUNK]);
    const [chunk] = await listUnembeddedChunks(workspace.id, document.id);

    await setChunkEmbeddings(
      workspace.id,
      document.id,
      [{ id: chunk!.id, embedding: unitVector(0) }],
      "gemini-embedding-001",
    );

    const [stored] = await db
      .select({ model: chunks.embeddingModel })
      .from(chunks)
      .where(eq(chunks.id, chunk!.id));
    expect(stored!.model).toBe("gemini-embedding-001");
  });

  it("deletes a document and its chunks together", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);
    await insertChunks(workspace.id, document.id, [CHUNK]);

    expect(await deleteDocumentInWorkspace(workspace.id, document.id)).toBe(
      true,
    );

    const orphans = await db
      .select()
      .from(chunks)
      .where(eq(chunks.documentId, document.id));
    expect(orphans).toHaveLength(0);
  });
});

describe("deleting a document that answers used", () => {
  const passageOf = (documentId: string, quote: string): MessageCitation => ({
    chunkId: "00000000-0000-4000-8000-000000000001",
    documentId,
    filename: "handbook.pdf",
    pageNumber: 3,
    charStart: 0,
    charEnd: quote.length,
    quote,
  });

  /** One exchange in a conversation of its own. Straight into the table, since
   * `appendMessages` would drop the passage of another workspace's document. */
  async function answerIn(workspaceId: string, citations: MessageCitation[]) {
    const [chat] = await db.insert(chats).values({ workspaceId }).returning();
    await db.insert(messages).values([
      { chatId: chat!.id, position: 0, role: "user", content: "How long?" },
      {
        chatId: chat!.id,
        position: 1,
        role: "assistant",
        content: "Thirty days [1].",
        citations,
      },
    ]);

    return async () => {
      const stored = await db
        .select({ citations: messages.citations })
        .from(messages)
        .where(eq(messages.chatId, chat!.id))
        .orderBy(messages.position);
      return stored.map((message) => message.citations);
    };
  }

  it("clears its passages from every conversation, and nothing else", async () => {
    const workspace = await createTestWorkspace(db);
    const gone = await seedDocument(workspace.id);
    const kept = await seedDocument(workspace.id, "kept.pdf");
    const first = passageOf(gone.id, "Paid in thirty days.");
    const second = passageOf(kept.id, "Receipts are required.");
    const third = passageOf(gone.id, "Claims need approval.");
    const mixed = await answerIn(workspace.id, [first, second, third]);
    const another = await answerIn(workspace.id, [third]);
    const unrelated = await answerIn(workspace.id, [second]);

    await deleteDocumentInWorkspace(workspace.id, gone.id);

    expect(await mixed()).toEqual([
      [],
      [{ ...first, quote: "" }, second, { ...third, quote: "" }],
    ]);
    expect(await another()).toEqual([[], [{ ...third, quote: "" }]]);
    expect(await unrelated()).toEqual([[], [second]]);
  });

  it("does not reach another workspace's conversations", async () => {
    const mine = await createTestWorkspace(db, { label: "mine" });
    const theirs = await createTestWorkspace(db, { label: "theirs" });
    const document = await seedDocument(mine.id);
    const passage = passageOf(document.id, "Paid in thirty days.");
    const elsewhere = await answerIn(theirs.id, [passage]);

    await deleteDocumentInWorkspace(mine.id, document.id);

    expect(await elsewhere()).toEqual([[], [passage]]);
  });

  it("clears them for an id sent in capitals, which matches the row", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);
    const passage = passageOf(document.id, "Paid in thirty days.");
    const answer = await answerIn(workspace.id, [passage]);

    await deleteDocumentInWorkspace(workspace.id, document.id.toUpperCase());

    expect(await answer()).toEqual([[], [{ ...passage, quote: "" }]]);
  });
});

describe("embedded chunks by model", () => {
  /** Four chunks of one document in a fresh workspace, none embedded yet. */
  async function fourChunks() {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);
    await insertChunks(
      workspace.id,
      document.id,
      [0, 1, 2, 3].map((chunkIndex) => ({ ...CHUNK, chunkIndex })),
    );
    const pending = await listUnembeddedChunks(workspace.id, document.id);

    return { workspace, document, pending };
  }

  const byModel = (rows: { model: string | null; chunks: number }[]) =>
    [...rows].sort((a, b) => (a.model ?? "").localeCompare(b.model ?? ""));

  it("groups embedded chunks by the model that wrote them", async () => {
    const { workspace, document, pending } = await fourChunks();
    await setChunkEmbeddings(
      workspace.id,
      document.id,
      [
        { id: pending[0]!.id, embedding: unitVector(0) },
        { id: pending[1]!.id, embedding: unitVector(1) },
      ],
      "fake",
    );
    await setChunkEmbeddings(
      workspace.id,
      document.id,
      [{ id: pending[2]!.id, embedding: unitVector(2) }],
      "gemini-embedding-001",
    );

    // The fourth stays unembedded: retrieval cannot reach it, so it is not counted.
    expect(byModel(await countEmbeddedChunksByModel(workspace.id))).toEqual([
      { model: "fake", chunks: 2 },
      { model: "gemini-embedding-001", chunks: 1 },
    ]);
  });

  it("lists what another model wrote", async () => {
    const { workspace, document, pending } = await fourChunks();
    await setChunkEmbeddings(
      workspace.id,
      document.id,
      [{ id: pending[0]!.id, embedding: unitVector(0) }],
      "fake",
    );
    await setChunkEmbeddings(
      workspace.id,
      document.id,
      [{ id: pending[1]!.id, embedding: unitVector(1) }],
      "gemini-embedding-001",
    );

    const listed = await listChunksFromOtherModels(
      workspace.id,
      document.id,
      "fake",
      10,
    );

    // Not the fake's own, and not the two with no vector, which are ingestion's.
    expect(listed.map((chunk) => chunk.id)).toEqual([pending[1]!.id]);
  });

  it("lists nothing in another workspace's document", async () => {
    const mine = await fourChunks();
    const theirs = await fourChunks();
    await setChunkEmbeddings(
      theirs.workspace.id,
      theirs.document.id,
      [{ id: theirs.pending[0]!.id, embedding: unitVector(0) }],
      "gemini-embedding-001",
    );

    expect(
      await listChunksFromOtherModels(
        mine.workspace.id,
        theirs.document.id,
        "fake",
        10,
      ),
    ).toEqual([]);
  });

  it("counts only the workspace it is asked about", async () => {
    const mine = await fourChunks();
    const theirs = await fourChunks();
    await setChunkEmbeddings(
      theirs.workspace.id,
      theirs.document.id,
      [{ id: theirs.pending[0]!.id, embedding: unitVector(0) }],
      "gemini-embedding-001",
    );

    expect(await countEmbeddedChunksByModel(mine.workspace.id)).toEqual([]);
  });
});

describe("tenant isolation", () => {
  it("does not list another workspace's documents", async () => {
    const [mine, theirs] = await Promise.all([
      createTestWorkspace(db, { label: "mine" }),
      createTestWorkspace(db, { label: "theirs" }),
    ]);
    await seedDocument(theirs.id, "secret.pdf");

    const visible = await listDocuments(mine.id);

    expect(visible.map((d) => d.filename)).not.toContain("secret.pdf");
    expect(visible).toHaveLength(0);
  });

  it("does not find another workspace's document by id", async () => {
    // Guessing a UUID must not be enough. This is the check that makes ids
    // unguessable-or-not irrelevant.
    const [mine, theirs] = await Promise.all([
      createTestWorkspace(db, { label: "mine" }),
      createTestWorkspace(db, { label: "theirs" }),
    ]);
    const theirDocument = await seedDocument(theirs.id);

    expect(await findDocumentInWorkspace(mine.id, theirDocument.id)).toBeNull();
  });

  it("refuses to update another workspace's document", async () => {
    const [mine, theirs] = await Promise.all([
      createTestWorkspace(db, { label: "mine" }),
      createTestWorkspace(db, { label: "theirs" }),
    ]);
    const theirDocument = await seedDocument(theirs.id);

    const result = await updateDocument(mine.id, theirDocument.id, {
      status: "failed",
      error: "tampered",
    });

    expect(result).toBeNull();
    const untouched = await findDocumentInWorkspace(
      theirs.id,
      theirDocument.id,
    );
    expect(untouched!.status).toBe("queued");
    expect(untouched!.error).toBeNull();
  });

  it("refuses to delete another workspace's document", async () => {
    const [mine, theirs] = await Promise.all([
      createTestWorkspace(db, { label: "mine" }),
      createTestWorkspace(db, { label: "theirs" }),
    ]);
    const theirDocument = await seedDocument(theirs.id);

    expect(await deleteDocumentInWorkspace(mine.id, theirDocument.id)).toBe(
      false,
    );
    expect(
      await findDocumentInWorkspace(theirs.id, theirDocument.id),
    ).not.toBeNull();
  });

  it("does not read another workspace's chunks", async () => {
    // Chunks carry no workspace_id of their own; they inherit it through their
    // document. If a query ever stops joining, this is what notices.
    const [mine, theirs] = await Promise.all([
      createTestWorkspace(db, { label: "mine" }),
      createTestWorkspace(db, { label: "theirs" }),
    ]);
    const theirDocument = await seedDocument(theirs.id);
    await insertChunks(theirs.id, theirDocument.id, [CHUNK]);

    expect(await listUnembeddedChunks(mine.id, theirDocument.id)).toHaveLength(
      0,
    );
    expect(await countChunks(mine.id, theirDocument.id)).toBe(0);
    expect(await countChunks(theirs.id, theirDocument.id)).toBe(1);
  });

  it("refuses to attach chunks to another workspace's document", async () => {
    const [mine, theirs] = await Promise.all([
      createTestWorkspace(db, { label: "mine" }),
      createTestWorkspace(db, { label: "theirs" }),
    ]);
    const theirDocument = await seedDocument(theirs.id);

    const inserted = await insertChunks(mine.id, theirDocument.id, [CHUNK]);

    expect(inserted).toHaveLength(0);
    expect(await countChunks(theirs.id, theirDocument.id)).toBe(0);
  });

  it("refuses to write embeddings into another workspace's chunks", async () => {
    const [mine, theirs] = await Promise.all([
      createTestWorkspace(db, { label: "mine" }),
      createTestWorkspace(db, { label: "theirs" }),
    ]);
    const theirDocument = await seedDocument(theirs.id);
    await insertChunks(theirs.id, theirDocument.id, [CHUNK]);
    const [chunk] = await listUnembeddedChunks(theirs.id, theirDocument.id);

    const written = await setChunkEmbeddings(
      mine.id,
      theirDocument.id,
      [{ id: chunk!.id, embedding: unitVector(3) }],
      "fake",
    );

    expect(written).toBe(0);
    expect(
      await listUnembeddedChunks(theirs.id, theirDocument.id),
    ).toHaveLength(1);
  });

  it("writes only the named document's chunks when handed a mixture", async () => {
    // One statement writes the whole batch, so the ownership filter is the only
    // thing stopping `WHERE id = v.id` matching another document's chunk.
    const workspace = await createTestWorkspace(db);
    const [mine, other] = await Promise.all([
      seedDocument(workspace.id, "mine.pdf"),
      seedDocument(workspace.id, "other.pdf"),
    ]);
    await insertChunks(workspace.id, mine.id, [CHUNK]);
    await insertChunks(workspace.id, other.id, [CHUNK]);

    const [ours] = await listUnembeddedChunks(workspace.id, mine.id);
    const [theirs] = await listUnembeddedChunks(workspace.id, other.id);

    const written = await setChunkEmbeddings(
      workspace.id,
      mine.id,
      [
        { id: ours!.id, embedding: unitVector(0) },
        { id: theirs!.id, embedding: unitVector(1) },
      ],
      "fake",
    );

    expect(written).toBe(1);
    expect(await listUnembeddedChunks(workspace.id, mine.id)).toHaveLength(0);
    expect(await listUnembeddedChunks(workspace.id, other.id)).toHaveLength(1);
  });
});

describe("a batch of embeddings and a delete that overlaps it", () => {
  async function seedBatch() {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);
    await insertChunks(workspace.id, document.id, [
      CHUNK,
      { ...CHUNK, chunkIndex: 1 },
    ]);
    const pending = await listUnembeddedChunks(workspace.id, document.id);

    return {
      document,
      store: () =>
        setChunkEmbeddings(
          workspace.id,
          document.id,
          pending.map(({ id }, index) => ({
            id,
            embedding: unitVector(index),
          })),
          "fake",
        ),
      remove: () => deleteDocumentInWorkspace(workspace.id, document.id),
    };
  }

  it("holds the document, so the delete waits there", async () => {
    const { document, store, remove } = await seedBatch();

    const [stored, refused] = await overlap(
      store,
      async () => {
        // Not by the outcome: whether the two deadlock depends on the order in
        // which their query plans take the chunks.
        const refused = await db
          .select({ id: documents.id })
          .from(documents)
          .where(eq(documents.id, document.id))
          .for("update", { noWait: true })
          .then(() => null, sqlStateOf);
        await remove();
        return refused;
      },
      (sql) => sql`lock table chunks in share mode`,
    );

    expect(refused).toBe("55P03");
    expect(stored).toBe(2);
  });

  it("stores nothing when the delete came first", async () => {
    const { document, store, remove } = await seedBatch();

    const [removed, stored] = await overlap(
      remove,
      store,
      // Stops the delete, but not a batch that goes straight to the chunks.
      (sql) =>
        sql`select 1 from chunks where document_id = ${document.id} for key share`,
    );

    expect(removed).toBe(true);
    expect(stored).toBe(0);
  });
});

describe("stale processing watchdog", () => {
  it("fails documents abandoned mid-processing", async () => {
    // `after()` dies with its serverless invocation, so a timeout leaves a
    // document in `processing` with nothing left running to finish it.
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);

    await db
      .update(documents)
      .set({
        status: "processing",
        updatedAt: new Date(Date.now() - 60 * 60_000),
      })
      .where(eq(documents.id, document.id));

    await failStaleProcessing();

    const after = await findDocumentInWorkspace(workspace.id, document.id);
    expect(after!.status).toBe("failed");
    expect(after!.error).toMatch(/stopped unexpectedly/i);
    expect(after!.failureReason).toBe("interrupted");
  });

  it("leaves recently-updated processing documents alone", async () => {
    const workspace = await createTestWorkspace(db);
    const document = await seedDocument(workspace.id);
    await updateDocument(workspace.id, document.id, { status: "processing" });

    await failStaleProcessing();

    const after = await findDocumentInWorkspace(workspace.id, document.id);
    expect(after!.status).toBe("processing");
  });

  it("skips a document another writer holds, and fails it the next time", async () => {
    const workspace = await createTestWorkspace(db);
    const held = await seedDocument(workspace.id, "held.pdf");
    const free = await seedDocument(workspace.id, "free.pdf");
    await db
      .update(documents)
      .set({
        status: "processing",
        updatedAt: new Date(Date.now() - 60 * 60_000),
      })
      .where(eq(documents.workspaceId, workspace.id));
    const statuses = async () =>
      Object.fromEntries(
        (await listDocuments(workspace.id)).map((row) => [row.id, row.status]),
      );

    const { client: writer } = createTestClient();
    try {
      await writer`begin`;
      // Lets go by itself, so a sweep that waited would fail here, not hang.
      await writer`set local idle_in_transaction_session_timeout = '2s'`;
      await writer`select 1 from documents where id = ${held.id} for update`;
      await failStaleProcessing();
    } finally {
      await writer.end();
    }
    expect(await statuses()).toEqual({
      [held.id]: "processing",
      [free.id]: "failed",
    });

    await failStaleProcessing();
    expect(await statuses()).toMatchObject({ [held.id]: "failed" });
  });
});

describe("account erasure", () => {
  it("removes the entire graph belonging to a user", async () => {
    const user = await createTestUser(db, "erasure-subject");
    const workspace = await createTestWorkspace(db, {
      ownerId: user.id,
      label: "erasure-workspace",
    });
    const document = await seedDocument(workspace.id);
    await insertChunks(workspace.id, document.id, [CHUNK]);

    expect(await deleteUserAccount(user.id)).toBe(true);

    // Documents and chunks go with the workspace, which goes with the user.
    expect(await findDocumentInWorkspace(workspace.id, document.id)).toBeNull();
    const remainingChunks = await db
      .select()
      .from(chunks)
      .where(eq(chunks.documentId, document.id));
    expect(remainingChunks).toHaveLength(0);
  });

  it("leaves other users' data completely untouched", async () => {
    // The assertion that makes erasure safe to ship: deleting one account must
    // not be a cascade that reaches sideways.
    const [alice, bob] = await Promise.all([
      createTestUser(db, "alice"),
      createTestUser(db, "bob"),
    ]);
    const [aliceWorkspace, bobWorkspace] = await Promise.all([
      createTestWorkspace(db, { ownerId: alice.id, label: "alice-ws" }),
      createTestWorkspace(db, { ownerId: bob.id, label: "bob-ws" }),
    ]);
    const bobDocument = await seedDocument(bobWorkspace.id, "bob.pdf");
    await insertChunks(bobWorkspace.id, bobDocument.id, [CHUNK]);

    await deleteUserAccount(alice.id);

    expect(await listDocuments(aliceWorkspace.id)).toHaveLength(0);
    expect(await listDocuments(bobWorkspace.id)).toHaveLength(1);
    expect(await countChunks(bobWorkspace.id, bobDocument.id)).toBe(1);
  });

  it("reports whether an account existed", async () => {
    expect(
      await deleteUserAccount("00000000-0000-0000-0000-000000000000"),
    ).toBe(false);
  });
});

describe("admitting an upload against the cap", () => {
  it("lets exactly the cap through when uploads arrive together", async () => {
    // The dropzone posts a multi-file selection without awaiting, so this is the
    // ordinary path. Counting outside the insert admitted all six.
    const workspace = await createTestWorkspace(db, { label: "cap-race" });
    const limit = 3;

    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        createQueuedDocumentUnless(
          workspace.id,
          {
            filename: `file-${String(index)}.pdf`,
            mimeType: "application/pdf",
            sizeBytes: 2048,
          },
          (holdings) => (holdings.documents >= limit ? "full" : null),
        ),
      ),
    );

    expect(results.filter((result) => result.admitted)).toHaveLength(limit);

    const stored = await db
      .select()
      .from(documents)
      .where(eq(documents.workspaceId, workspace.id));
    expect(stored).toHaveLength(limit);
  });

  it("reports the holdings it refused on, so the caller can name them", async () => {
    const workspace = await createTestWorkspace(db, { label: "cap-holdings" });
    await seedDocument(workspace.id, "already-here.pdf");

    const result = await createQueuedDocumentUnless(
      workspace.id,
      { filename: "next.pdf", mimeType: "application/pdf", sizeBytes: 2048 },
      (holdings) => (holdings.documents >= 1 ? "full" : null),
    );

    expect(result.admitted).toBe(false);
    if (result.admitted) return;
    expect(result.holdings.documents).toBe(1);
  });
});
