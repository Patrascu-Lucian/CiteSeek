import { NextResponse } from "next/server";

import { authorizeWorkspace, isDenied } from "@/lib/documents/authorize";
import { DOCUMENT_NOT_FOUND } from "@/lib/documents/not-found";
import {
  deleteDocumentInWorkspace,
  findDocumentInWorkspace,
} from "@/lib/documents/queries";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; documentId: string }> },
) {
  const { workspaceId, documentId } = await params;

  const auth = await authorizeWorkspace(workspaceId, "read");
  if (isDenied(auth)) return auth;

  const document = await findDocumentInWorkspace(auth.workspaceId, documentId);
  if (!document) {
    return NextResponse.json(DOCUMENT_NOT_FOUND, { status: 404 });
  }

  // What the source panel reads, never the row: its `error` is for the operator.
  const { id, filename, contentText } = document;
  return NextResponse.json({ document: { id, filename, contentText } });
}

/** Real deletion: the row with its text, the chunks and embeddings by cascade,
 * and the passages saved with earlier answers (ADR 068). */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ workspaceId: string; documentId: string }> },
) {
  const { workspaceId, documentId } = await params;

  const auth = await authorizeWorkspace(workspaceId, "write");
  if (isDenied(auth)) return auth;

  const deleted = await deleteDocumentInWorkspace(auth.workspaceId, documentId);
  if (!deleted) {
    return NextResponse.json(DOCUMENT_NOT_FOUND, { status: 404 });
  }

  return new NextResponse(null, { status: 204 });
}
