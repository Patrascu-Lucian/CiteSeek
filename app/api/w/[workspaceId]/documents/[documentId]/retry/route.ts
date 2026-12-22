import { NextResponse, after } from "next/server";

import { authorizeWorkspace, isDenied } from "@/lib/documents/authorize";
import { DOCUMENT_NOT_FOUND } from "@/lib/documents/not-found";
import { countChunks, findDocumentInWorkspace } from "@/lib/documents/queries";
import { canRetry } from "@/lib/rag/failure-reason";
import { resumeEmbedding } from "@/lib/rag/ingest";
import { clientIpHash } from "@/lib/usage/client-ip";
import { enforceUsageLimits } from "@/lib/usage/enforce";
import { recordUsage } from "@/lib/usage/queries";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Retry a failed document.
 *
 * Only embedding is retried, never extraction. A document that failed while
 * parsing has no chunks to resume, and re-running a parser that already rejected
 * the file would fail identically — so the caller is told to delete and
 * re-upload instead of being given a button that quietly does nothing.
 *
 * `resumeEmbedding` skips chunks that already have vectors, so a retry after a
 * rate limit costs only the remainder rather than the whole document again.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string; documentId: string }> },
) {
  const { workspaceId, documentId } = await params;

  const auth = await authorizeWorkspace(workspaceId, "write");
  if (isDenied(auth)) return auth;

  const ipHash = clientIpHash(request.headers);

  // Same position as every other metered route — straight after authorization,
  // before any work. A retry resumes embedding, so it spends quota exactly like
  // a first upload does; leaving it unmetered would make "retry" the cheap way
  // around the cap.
  const refused = await enforceUsageLimits(auth, ipHash);
  if (refused) return refused;

  const document = await findDocumentInWorkspace(auth.workspaceId, documentId);
  if (!document) {
    return NextResponse.json(DOCUMENT_NOT_FOUND, { status: 404 });
  }

  const retryable = canRetry({
    status: document.status,
    hasText: document.contentText !== null,
    chunks: await countChunks(auth.workspaceId, documentId),
  });

  if (!retryable) {
    return NextResponse.json(
      document.status === "failed"
        ? {
            error:
              "There is nothing to retry for this document. Delete it and upload the file again.",
            reason: "unrecoverable",
          }
        : { error: "Only a failed document can be retried." },
      { status: 409 },
    );
  }

  after(async () => {
    const { embeddingTokens } = await resumeEmbedding(
      auth.workspaceId,
      documentId,
    );

    await recordUsage({
      actorType: auth.actorType,
      actorId: auth.actorId,
      ipHash,
      workspaceId: auth.workspaceId,
      kind: "embedding",
      inputTokens: embeddingTokens,
    });
  });

  return NextResponse.json({ retrying: true }, { status: 202 });
}
