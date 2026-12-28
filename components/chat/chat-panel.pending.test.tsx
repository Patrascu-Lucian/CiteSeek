import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ChatTransport, UIMessageChunk } from "ai";
import { type Mock, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatUIMessage } from "@/lib/ai/types";

import { ChatPanel } from "./chat-panel";

/** The real `useChat` over a stub transport, since what is asked while a delete
 * or an edit is pending goes through the SDK's own transcript. */

type Action = () => Promise<unknown>;
const actions = vi.hoisted(() => ({
  deleteConversationTurn: vi.fn<Action>(),
  clearFromTurn: vi.fn<Action>(),
}));
vi.mock("@/lib/chats/actions", () => actions);

const exchange = (n: number): ChatUIMessage[] => [
  { id: `q${n}`, role: "user", parts: [{ type: "text", text: `Ask ${n}?` }] },
  {
    id: `a${n}`,
    role: "assistant",
    parts: [{ type: "text", text: `Reply ${n}.` }],
  },
];

/** An action the test settles by hand, once per call. */
function pending(action: Mock<Action>) {
  const calls: { resolve: (value: unknown) => void; reject: () => void }[] = [];
  action.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        calls.push({ resolve, reject: () => reject(new Error("lost")) });
      }),
  );
  return calls;
}

function setup(turns = 2) {
  let answer!: ReadableStreamDefaultController<UIMessageChunk>;
  const transport: ChatTransport<ChatUIMessage> = {
    sendMessages: () =>
      Promise.resolve(
        new ReadableStream({
          start: (controller) => {
            answer = controller;
          },
        }),
      ),
    reconnectToStream: () => Promise.resolve(null),
  };
  const onTurnComplete = vi.fn();

  render(
    <ChatPanel
      workspaceId="w1"
      chatId="c1"
      hasReadyDocuments
      signedIn
      canDelete
      transport={transport}
      initialMessages={Array.from({ length: turns }, (_, index) =>
        exchange(index + 1),
      ).flat()}
      onOpenSource={vi.fn()}
      onTurnComplete={onTurnComplete}
      openChunkId={null}
    />,
  );

  return {
    onTurnComplete,
    startAnswering: async (question: string) => {
      await userEvent.type(
        screen.getByRole("textbox", { name: /ask a question/i }),
        `${question}{Enter}`,
      );
      await waitFor(() => expect(answer).toBeDefined());
      answer.enqueue({ type: "start" });
      answer.enqueue({ type: "text-start", id: "0" });
      answer.enqueue({ type: "text-delta", id: "0", delta: "Newer reply" });
      await screen.findByText("Newer reply", undefined, { timeout: 5_000 });
    },
    finishAnswering: async () => {
      answer.enqueue({ type: "text-delta", id: "0", delta: ", finished." });
      answer.enqueue({ type: "text-end", id: "0" });
      answer.enqueue({ type: "finish" });
      answer.close();
      await screen.findByText("Newer reply, finished.");
    },
  };
}

async function deleteExchange(n: number) {
  await userEvent.click(
    screen.getByRole("button", {
      name: new RegExp(`^Delete the exchange starting “Ask ${n}`),
    }),
  );
  await userEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Delete exchange",
    }),
  );
}

async function editQuestion(n: number) {
  await userEvent.click(
    screen.getByRole("button", {
      name: new RegExp(`^Edit the question “Ask ${n}`),
    }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Ask again" }));
}

/** The transcript as it reads: the role each row announces, left out. */
const rows = () =>
  within(screen.getAllByRole("list")[0]!)
    .getAllByRole("listitem")
    .map((row) => row.textContent.replace(/^(You asked:|Answer:)/, ""));

beforeEach(() => vi.clearAllMocks());

describe("a question asked while a delete or an edit is pending", () => {
  it.each([
    [
      "delete",
      actions.deleteConversationTurn,
      () => deleteExchange(2),
      "That exchange may still be here",
    ],
    [
      "edit",
      actions.clearFromTurn,
      () => editQuestion(2),
      "That question may be unchanged",
    ],
  ])(
    "stays, with its answer, when the %s fails",
    async (_what, action, start, notice) => {
      const calls = pending(action);
      const { startAnswering, finishAnswering } = setup();
      await start();
      await startAnswering("Newer?");

      act(() => calls[0]!.reject());
      await screen.findByText(notice);
      // Still streaming: the SDK appends an answer again once its row is gone.
      await finishAnswering();

      expect(rows()).toEqual([
        "Ask 1?",
        "Reply 1.",
        "Ask 2?",
        "Reply 2.",
        "Newer?",
        "Newer reply, finished.",
      ]);
    },
  );
});

// Next sends a page's actions one at a time, so they fail in the order asked.
describe("two deletes that both fail", () => {
  it.each([
    [2, 3],
    [3, 2],
  ])(
    "come back one by one, each in its place: %i, then %i",
    async (one, two) => {
      const calls = pending(actions.deleteConversationTurn);
      setup(3);
      await screen.findByText("Reply 3.", undefined, { timeout: 5_000 });
      const before = rows();
      await deleteExchange(one);
      await deleteExchange(two);

      act(() => calls[0]!.reject());
      await waitFor(() => {
        expect(rows()).toEqual([
          "Ask 1?",
          "Reply 1.",
          `Ask ${one}?`,
          `Reply ${one}.`,
        ]);
      });

      act(() => calls[1]!.reject());
      await waitFor(() => expect(rows()).toEqual(before));
    },
  );
});

it("an edit takes along what a failed delete put back below it", async () => {
  const deletes = pending(actions.deleteConversationTurn);
  const edits = pending(actions.clearFromTurn);
  setup(3);
  await deleteExchange(3);
  await editQuestion(2);
  act(() => deletes[0]!.reject());
  await waitFor(() => expect(rows()).toContain("Ask 3?"));

  act(() => edits[0]!.resolve({ cleared: true }));

  await waitFor(() => expect(rows()).toContain("Ask 2?"));
  expect(rows()).not.toContain("Ask 3?");
});

describe("what a finished delete reports", () => {
  it("refreshes the page after a delete, and not after a failed one", async () => {
    const calls = pending(actions.deleteConversationTurn);
    const { onTurnComplete } = setup();

    await deleteExchange(2);
    act(() => calls[0]!.reject());
    await screen.findByText("That exchange may still be here");
    expect(onTurnComplete).not.toHaveBeenCalled();

    await deleteExchange(2);
    act(() => calls[1]!.resolve({ deleted: true }));

    await waitFor(() => expect(onTurnComplete).toHaveBeenCalledOnce());
    // And the earlier failure is no longer true.
    expect(
      screen.queryByText("That exchange may still be here"),
    ).not.toBeInTheDocument();
    expect(rows()).toEqual(["Ask 1?", "Reply 1."]);
  });
});
