/** The document routes' own 404. The status alone does not mean a document is
 * gone: `authorize.ts` answers it too, to a signed-out reader among others. */
export const DOCUMENT_NOT_FOUND = {
  error: "Document not found.",
  reason: "document-not-found",
} as const;

/** Reads the body of a 404 only, so the caller can still read any other. */
export async function isDocumentNotFound(response: Response): Promise<boolean> {
  if (response.status !== 404) return false;

  const body = (await response.json().catch(() => null)) as {
    reason?: unknown;
  } | null;

  return body?.reason === DOCUMENT_NOT_FOUND.reason;
}
