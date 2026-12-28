import type { LoadDocumentText } from "@/components/chat/source-panel";

import { isDocumentNotFound } from "./not-found";

/**
 * The workspace loader, extracted from `SourcePanel` when local mode needed a
 * second one. The route's own 404 is a deleted document rather than a failure —
 * the panel says so instead of showing an error, because a citation outliving
 * its source is expected, not broken.
 */
export function workspaceDocumentText(workspaceId: string): LoadDocumentText {
  return async (documentId) => {
    const response = await fetch(
      `/api/w/${workspaceId}/documents/${documentId}`,
    );

    if (await isDocumentNotFound(response)) {
      return { status: "unavailable", reason: "deleted" };
    }
    if (response.status === 404) {
      return { status: "unavailable", reason: "denied" };
    }
    if (!response.ok) return { status: "error" };

    const payload = (await response.json()) as {
      document: { contentText: string | null };
    };

    return payload.document.contentText
      ? { status: "loaded", contentText: payload.document.contentText }
      : { status: "unavailable", reason: "no-text" };
  };
}
