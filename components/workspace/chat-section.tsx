"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";

import { ChatPanel } from "@/components/chat/chat-panel";
import type { ChatUIMessage } from "@/lib/ai/types";
import type { CapCopy } from "@/lib/limits/caps";

import { usePanelKey } from "./use-panel-key";
import { useRefreshOnLeaving } from "./use-refresh-on-leaving";
import { useWorkspaceShell } from "./workspace-shell-context";

/** The only per-route part of the workspace, which is what lets the shell above
 * it survive a conversation change (ADR 041). */
export function ChatSection({
  workspaceId,
  activeChatId,
  initialMessages,
  signedIn,
  isDemo,
  canWrite,
  messageCap,
}: {
  workspaceId: string;
  activeChatId: string | null;
  initialMessages: ChatUIMessage[];
  signedIn: boolean;
  isDemo: boolean;
  canWrite: boolean;
  messageCap: CapCopy | null;
}) {
  const router = useRouter();
  const {
    hasReadyDocuments,
    readyFilenames,
    openSource,
    closeSourceOf,
    openChunkId,
    isGone,
  } = useWorkspaceShell();

  const { key, onAsk, onStored } = usePanelKey(activeChatId, initialMessages);

  // Reaches the layout too, which is what keeps the conversation list current.
  const refreshFromServer = useCallback(() => {
    onStored();
    router.refresh();
  }, [onStored, router]);
  const refreshOnLeaving = useRefreshOnLeaving();

  return (
    <section aria-labelledby="chat-heading" className="mt-12 space-y-4">
      {/* Focusable for the source panel, which closes to here when the citation
          that opened it is gone. */}
      <h2
        id="chat-heading"
        tabIndex={-1}
        className="text-lg font-medium outline-none"
      >
        Ask
      </h2>

      <ChatPanel
        key={key}
        workspaceId={workspaceId}
        chatId={activeChatId}
        hasReadyDocuments={hasReadyDocuments}
        signedIn={signedIn}
        isDemo={isDemo}
        onOpenSource={openSource}
        onTurnsRemoved={closeSourceOf}
        openChunkId={openChunkId}
        isGone={isGone}
        initialMessages={initialMessages}
        messageCap={messageCap}
        canUpload={canWrite}
        canDelete={canWrite && signedIn}
        documents={readyFilenames}
        onAsk={onAsk}
        // A guest's turns are never written down, so nothing goes stale.
        onTurnComplete={signedIn ? refreshFromServer : undefined}
        onTurnCutShort={signedIn ? refreshOnLeaving : undefined}
      />
    </section>
  );
}
