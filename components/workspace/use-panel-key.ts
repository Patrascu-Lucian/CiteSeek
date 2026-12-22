import { useCallback, useReducer } from "react";

import type { ChatUIMessage } from "@/lib/ai/types";

type Panel = {
  key: number;
  chatId: string | null;
  askedIds: readonly string[];
  unstored: boolean;
};

type Action =
  | { type: "asked"; id: string }
  | { type: "stored" }
  | {
      type: "opened";
      chatId: string | null;
      questionIds: readonly string[];
    };

function reduce(panel: Panel, action: Action): Panel {
  switch (action.type) {
    case "asked":
      return {
        ...panel,
        askedIds: [...panel.askedIds, action.id],
        unstored: true,
      };
    case "stored":
      return { ...panel, unstored: false };
    case "opened": {
      const { chatId, questionIds } = action;
      // Every question: another tab can have asked some of them, and a Retry can
      // have stored one twice.
      const begunHere =
        panel.chatId === null &&
        (questionIds.length > 0
          ? questionIds.every((id) => panel.askedIds.includes(id))
          : panel.unstored);

      return begunHere
        ? { ...panel, chatId }
        : { key: panel.key + 1, chatId, askedIds: [], unstored: false };
    }
  }
}

/** Keyed, not synced: `useChat` seeds from its messages once. A first question is
 * asked before its conversation has an id, and a new panel for that id lost the
 * draft and any answer still on its way. */
export function usePanelKey(
  chatId: string | null,
  messages: readonly ChatUIMessage[],
) {
  // Not `useState`: it computes an update early, from a refresh that React has
  // rendered and not committed.
  const [panel, dispatch] = useReducer(reduce, {
    key: 0,
    chatId,
    askedIds: [],
    unstored: false,
  });

  if (panel.chatId !== chatId) {
    const questionIds = messages
      .filter(({ role }) => role === "user")
      .map(({ id }) => id);
    dispatch({ type: "opened", chatId, questionIds });
  }

  return {
    key: panel.key,
    onAsk: useCallback((id: string) => dispatch({ type: "asked", id }), []),
    onStored: useCallback(() => dispatch({ type: "stored" }), []),
  };
}
