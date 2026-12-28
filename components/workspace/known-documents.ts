import type { DocumentSummary } from "@/lib/documents/queries";

/** What a page knows about its workspace's documents. A list can arrive late and
 * still hold a document that is gone, so confirmed deletes are kept beside it. */
export type KnownDocuments = {
  /** As the server last sent it. */
  listed: readonly DocumentSummary[];
  /** Every id a list on this page has held. */
  seen: ReadonlySet<string>;
  deleted: ReadonlySet<string>;
};

export const NOTHING_KNOWN: KnownDocuments = {
  listed: [],
  seen: new Set(),
  deleted: new Set(),
};

export function withList(
  known: KnownDocuments,
  listed: readonly DocumentSummary[],
): KnownDocuments {
  return {
    ...known,
    listed,
    seen: new Set([...known.seen, ...listed.map(({ id }) => id)]),
  };
}

export function withDeleted(
  known: KnownDocuments,
  documentId: string,
): KnownDocuments {
  return { ...known, deleted: new Set(known.deleted).add(documentId) };
}

export function shownDocuments({
  listed,
  deleted,
}: KnownDocuments): DocumentSummary[] {
  return listed.filter(({ id }) => !deleted.has(id));
}

/** Deleted here, or listed here once and no longer. The second is derived rather
 * than stored: a list can arrive out of order, and the next has to put it right.
 * A document this page never listed, uploaded in another tab, is not gone. */
export function isGone(
  { listed, seen, deleted }: KnownDocuments,
  documentId: string,
): boolean {
  return (
    deleted.has(documentId) ||
    (seen.has(documentId) && !listed.some(({ id }) => id === documentId))
  );
}
