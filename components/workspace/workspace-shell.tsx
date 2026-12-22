// The server → client boundary. Repeating the directive lower down would make
// Next treat those components as client *entries*, whose function props must be
// Server Actions.
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, MessageSquareOff } from "lucide-react";

import { isDocumentNotFound } from "@/lib/documents/not-found";
import { workspaceDocumentText } from "@/lib/documents/text-loader";
import {
  type LoadDocumentText,
  type OpenCitation,
  SourcePanel,
  type SourceTarget,
  documentIdOf,
} from "@/components/chat/source-panel";
import { ConversationList } from "@/components/chat/conversation-list";
import { DocumentList } from "@/components/documents/document-list";
import { UploadDropzone } from "@/components/documents/upload-dropzone";
import { createConversation } from "@/lib/chats/actions";
import { uploadToWorkspace } from "@/lib/documents/upload";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { ChatSummary } from "@/lib/chats/queries";
import type { DocumentSummary } from "@/lib/documents/queries";
import { CAP_PARAM, type CapCopy } from "@/lib/limits/caps";

import {
  NOTHING_KNOWN,
  isGone,
  shownDocuments,
  withDeleted,
  withList,
} from "./known-documents";
import { useRefreshOnLeaving } from "./use-refresh-on-leaving";
import { WorkspaceShellProvider } from "./workspace-shell-context";

/** Owns `documents` and everything that mutates it. One owner, no prop copied
 * into state. */

const POLL_INTERVAL_MS = 2_000;

const RELOAD_TO_CHECK =
  "Reload the page to check. If you signed out in another tab, sign in again.";

const STILL_HERE = "That document is still here";

/** What the panel shows. A citation keeps where it was opened, because its answer
 * can be deleted while it is on screen. */
type Opened =
  | { target: Extract<SourceTarget, { kind: "document" }>; from?: undefined }
  | {
      target: Extract<SourceTarget, { kind: "citation" }>;
      from: { questionId: string | undefined; chatId: string | null };
    };

function isInFlight(documents: readonly DocumentSummary[]): boolean {
  return documents.some(
    (document) =>
      document.status === "queued" || document.status === "processing",
  );
}

async function errorIn(response: Response, fallback: string): Promise<string> {
  const payload = (await response.json().catch(() => null)) as {
    error?: unknown;
  } | null;
  return typeof payload?.error === "string" ? payload.error : fallback;
}

export function WorkspaceShell({
  workspaceId,
  initialDocuments,
  chats,
  canWrite,
  signedIn,
  conversationCap,
  children,
}: {
  workspaceId: string;
  initialDocuments: DocumentSummary[];
  /** Empty for guests, whose conversations are never stored. */
  chats: readonly ChatSummary[];
  canWrite: boolean;
  signedIn: boolean;
  /** Rendered only when `CAP_PARAM` is on the URL. */
  conversationCap: CapCopy | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [known, setKnown] = useState(() =>
    withList(NOTHING_KNOWN, initialDocuments),
  );
  const documents = useMemo(() => shownDocuments(known), [known]);
  const lists = useRef({ asked: 0, shown: 0 });
  const [pollError, setPollError] = useState<string | null>(null);
  // Not `pollError`: the next poll that succeeds would clear it.
  const [actionError, setActionError] = useState<
    (CapCopy & { documentId: string }) | null
  >(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hadFocus = useRef(false);

  const [opened, setOpened] = useState<Opened | null>(null);

  const documentsChanged = useRefreshOnLeaving();
  const forget = useCallback(
    (documentId: string) => {
      hadFocus.current = document.activeElement !== document.body;
      setKnown((current) => withDeleted(current, documentId));
      documentsChanged();
    },
    [documentsChanged],
  );

  // Memoized: the panel's effect depends on it, so a new function each render
  // would refetch the document on every keystroke elsewhere on the page.
  const loadDocumentText = useMemo<LoadDocumentText>(() => {
    const load = workspaceDocumentText(workspaceId);

    return async (documentId) => {
      const state = await load(documentId);
      // Deleted in another tab, and the panel is the first here to hear of it.
      if (state.status === "unavailable" && state.reason === "deleted") {
        forget(documentId);
      }
      return state;
    };
  }, [workspaceId, forget]);

  // The conversation list is server-rendered, so a rename or delete re-runs the
  // Server Component rather than mutating a second copy on the client.
  const refreshFromServer = useCallback(() => router.refresh(), [router]);

  const refresh = useCallback(
    async ({ quiet = false } = {}): Promise<DocumentSummary[] | null> => {
      const asked = ++lists.current.asked;
      const report = quiet ? () => undefined : setPollError;

      try {
        const response = await fetch(`/api/w/${workspaceId}/documents`);
        if (!response.ok) {
          report("Status updates paused. Reload the page to see the latest.");
          return null;
        }

        const payload = (await response.json()) as {
          documents: DocumentSummary[];
        };
        // A list asked for before the one on screen lacks what was uploaded
        // since, and polling may have stopped, so nothing would put it back.
        if (asked > lists.current.shown) {
          lists.current.shown = asked;
          setKnown((current) => withList(current, payload.documents));
        }
        setPollError(null);
        return payload.documents;
      } catch {
        // A failed poll is not a failed page. Keep the last known state visible
        // and say it may be stale, rather than blanking the list.
        report("Status updates paused — could not reach the server.");
        return null;
      }
    },
    [workspaceId],
  );

  // Polls only while something is actually in flight, and stops once every
  // document is terminal — see ADR 010.
  useEffect(() => {
    if (!isInFlight(documents)) return;

    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [documents, refresh]);

  // A deleted row takes its focused button with it. Asked before it went as well,
  // because a click into text also leaves focus on the body.
  useEffect(() => {
    if (hadFocus.current && document.activeElement === document.body) {
      headingRef.current?.focus({ preventScroll: true });
    }
    hadFocus.current = false;
  }, [known.deleted]);

  /** Null when the document is gone, whoever deleted it. */
  async function whyNotDeleted(
    documentId: string,
    response: Response | null,
  ): Promise<CapCopy | null> {
    if (response?.ok) return null;
    if (response?.status === 404) {
      return (await isDocumentNotFound(response))
        ? null
        : { title: STILL_HERE, detail: RELOAD_TO_CHECK };
    }

    // A reply can be lost, or fail, after the delete was stored, so the list
    // decides.
    const listed = await refresh({ quiet: true });
    if (listed === null) {
      return {
        title: "That document may still be here",
        detail: response
          ? RELOAD_TO_CHECK
          : "Could not reach the server. Reload the page to check.",
      };
    }
    if (!listed.some(({ id }) => id === documentId)) return null;

    return {
      title: STILL_HERE,
      detail: response
        ? await errorIn(response, "The server could not delete it. Try again.")
        : "Could not reach the server, so nothing was deleted.",
    };
  }

  async function remove(documentId: string, filename: string) {
    setBusyId(documentId);
    setActionError(null);
    // Emptied first, or a second delete of the same name is not announced.
    setAnnouncement("");

    const response = await fetch(
      `/api/w/${workspaceId}/documents/${documentId}`,
      { method: "DELETE" },
    ).catch(() => null);
    const failure = await whyNotDeleted(documentId, response);

    if (failure) {
      setActionError({ documentId, ...failure });
    } else {
      forget(documentId);
      setAnnouncement(`${filename} was deleted.`);
    }
    setBusyId(null);
  }

  async function retry(documentId: string, filename: string) {
    const notRetried = (detail: string) =>
      setActionError({
        documentId,
        title: "That document was not retried",
        detail,
      });

    setBusyId(documentId);
    setActionError(null);
    try {
      const response = await fetch(
        `/api/w/${workspaceId}/documents/${documentId}/retry`,
        { method: "POST" },
      );
      if (await isDocumentNotFound(response)) {
        forget(documentId);
        setAnnouncement(`${filename} was deleted.`);
        return;
      }
      if (!response.ok) {
        notRetried(
          response.status === 404
            ? RELOAD_TO_CHECK
            : await errorIn(
                response,
                "The server could not retry it. Try again.",
              ),
        );
        return;
      }
      documentsChanged();
      await refresh();
    } catch {
      notRetried("Could not reach the server, so nothing was retried.");
    } finally {
      setBusyId(null);
    }
  }

  const shownActionError =
    actionError && documents.some(({ id }) => id === actionError.documentId)
      ? actionError
      : null;

  // From the URL, because a layout is never given the `chatId` segment.
  // `/w/<id>` names none and opens `chats[0]`, which `listChats` orders newest.
  const namedChatId = pathname.match(/\/c\/([^/]+)$/)?.[1] ?? null;
  const activeChatId = namedChatId ?? chats[0]?.id ?? null;

  const readyFilenames = useMemo(
    () =>
      documents
        .filter((document) => document.status === "ready")
        .map((document) => document.filename),
    [documents],
  );

  const openSource = useCallback<OpenCitation>(
    (source, claim, questionId) =>
      setOpened({
        target: { kind: "citation", source, claim },
        from: { questionId, chatId: activeChatId },
      }),
    [activeChatId],
  );

  const closeSourceOf = useCallback(
    (messageIds: readonly string[]) =>
      setOpened((current) =>
        current?.from?.questionId &&
        messageIds.includes(current.from.questionId)
          ? null
          : current,
      ),
    [],
  );

  const shell = useMemo(
    () => ({
      hasReadyDocuments: readyFilenames.length > 0,
      readyFilenames,
      openSource,
      closeSourceOf,
      openChunkId:
        opened?.target.kind === "citation"
          ? opened.target.source.chunkId
          : null,
      isGone: (documentId: string) => isGone(known, documentId),
    }),
    [readyFilenames, openSource, closeSourceOf, opened, known],
  );

  // Asking first where asking is all a reader can do. `canWrite` is fixed per
  // workspace, so the chat never changes position while mounted (ADR 041).
  const chat = (
    <WorkspaceShellProvider value={shell}>{children}</WorkspaceShellProvider>
  );

  return (
    <>
      {canWrite ? null : chat}

      <section aria-labelledby="documents-heading" className="mt-10 space-y-4">
        <h2
          ref={headingRef}
          id="documents-heading"
          tabIndex={-1}
          className="text-lg font-medium outline-none"
        >
          Documents
        </h2>
        {/* `aria-live` spelled out: a dialog hides the page behind it except for
            elements that carry it, and a quick delete ends before its dialog. */}
        <p role="status" aria-live="polite" className="sr-only">
          {announcement}
        </p>

        <div className="space-y-4">
          {canWrite ? (
            <div>
              <UploadDropzone
                send={uploadToWorkspace(workspaceId)}
                onUploaded={async () => {
                  setAnnouncement("");
                  documentsChanged();
                  await refresh();
                }}
              />

              {/* Here, not in the dropzone: local mode shares that control and
                  sends nothing. */}
              <p className="text-muted-foreground mt-2 text-xs">
                You are uploading to a deployment on Google&rsquo;s{" "}
                <strong>paid Gemini tier</strong> — your document text is sent
                there to answer questions, and is not used to train their
                models.{" "}
                <Link href="/privacy" className="underline">
                  What is stored
                </Link>
              </p>
            </div>
          ) : null}

          <DocumentList
            documents={documents}
            canWrite={canWrite}
            busyId={busyId}
            pollError={pollError}
            // `void`: the prop returns void, and a floating promise on an event handler
            // silently swallows rejections.
            onRetry={(id, filename) => void retry(id, filename)}
            onDelete={(id, filename) => void remove(id, filename)}
            onOpen={(documentId, filename) => {
              setOpened({
                target: { kind: "document", documentId, filename },
              });
            }}
          />

          {shownActionError ? (
            <Notice
              icon={
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
              }
              tone="destructive"
              title={shownActionError.title}
              detail={shownActionError.detail}
            />
          ) : null}
        </div>

        {!canWrite ? (
          // A way forward rather than a dead end — a signed-in visitor already has
          // an account, so "Sign in" would go nowhere.
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <p>This workspace is read-only.</p>
            <Button asChild variant="outline" size="sm">
              <Link
                href={signedIn ? "/w" : "/sign-in"}
                prefetch={signedIn ? false : undefined}
              >
                {signedIn ? "Go to your workspace" : "Sign in to upload"}
              </Link>
            </Button>
          </div>
        ) : null}
      </section>

      {/*
        No history exists for a guest (ADR 013) or on the demo (ADR 040).
        `canWrite` rather than `!isDemo`, so the control disappears for the same
        reason the server refuses it.
      */}
      {signedIn && canWrite ? (
        <section
          aria-labelledby="conversations-heading"
          className="mt-12 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 id="conversations-heading" className="text-lg font-medium">
              Conversations
            </h2>
            {/* A form, never a link — see `createConversation`. */}
            <form action={createConversation.bind(null, workspaceId)}>
              <Button type="submit" variant="outline" size="sm">
                New conversation
              </Button>
            </form>
          </div>

          {conversationCap &&
          searchParams.get(CAP_PARAM) === "conversations" ? (
            <Notice
              icon={
                <MessageSquareOff
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
              }
              tone="muted"
              title={conversationCap.title}
              detail={conversationCap.detail}
            />
          ) : null}

          <ConversationList
            workspaceId={workspaceId}
            chats={chats}
            activeChatId={activeChatId}
            onChanged={refreshFromServer}
            onDeleted={(chatId) => {
              // No chat id was known yet if its first answer was still arriving.
              setOpened((current) =>
                current?.from && (current.from.chatId ?? chatId) === chatId
                  ? null
                  : current,
              );
            }}
          />
        </section>
      ) : null}

      {canWrite ? chat : null}

      <SourcePanel
        target={opened?.target ?? null}
        loadText={loadDocumentText}
        deleted={opened !== null && isGone(known, documentIdOf(opened.target))}
        fallbackFocusId={opened?.from ? "chat-heading" : "documents-heading"}
        onClose={() => setOpened(null)}
      />
    </>
  );
}
