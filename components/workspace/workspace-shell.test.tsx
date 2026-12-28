import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatSource, ChatUIMessage } from "@/lib/ai/types";
import { DOCUMENT_NOT_FOUND } from "@/lib/documents/not-found";
import type { DocumentSummary } from "@/lib/documents/queries";

import { ChatSection } from "./chat-section";
import { WorkspaceShell } from "./workspace-shell";

/** `refresh` is observed rather than merely stubbed: it is what re-renders the
 * server data behind the conversation list. */
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
const nav = vi.hoisted(() => ({ pathname: "/w/w1", search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

/** The actions reach Auth.js through `authorizeWorkspace`, which has no server
 * to run in here. Their behaviour is covered in `actions.integration.test.ts`. */
const actions = vi.hoisted(() => ({
  createConversation: vi.fn(),
  deleteConversationTurn: vi.fn(),
  clearFromTurn: vi.fn(),
}));
vi.mock("@/lib/chats/actions", () => actions);

type TurnEnd = { isAbort: boolean; isError: boolean };
const FINISHED: TurnEnd = { isAbort: false, isError: false };

/** The stub keeps `onFinish` so a test can end a turn — the event this reacts to. */
const chat = vi.hoisted(() => ({
  onFinish: undefined as ((end: TurnEnd) => void) | undefined,
  error: undefined as Error | undefined,
  sendMessage: vi.fn<(message: { id: string }) => void>(),
}));

vi.mock("@ai-sdk/react", async () => {
  const { useState } = await import("react");

  return {
    useChat: (options: {
      onFinish?: (end: TurnEnd) => void;
      messages?: readonly unknown[];
    }) => {
      chat.onFinish = options.onFinish;

      // `useState`, not the prop returned directly: the real `useChat` seeds
      // once per mount, and a mock that echoed the prop would pass the tests
      // below whether or not the transcript follows the conversation.
      const [messages, setMessages] = useState(options.messages ?? []);

      return {
        messages,
        setMessages,
        status: "ready",
        error: chat.error,
        sendMessage: chat.sendMessage,
        regenerate: vi.fn(),
        stop: vi.fn(),
        clearError: vi.fn(),
      };
    },
  };
});

function doc(overrides: Partial<DocumentSummary> = {}): DocumentSummary {
  return {
    id: "doc-1",
    filename: "handbook.pdf",
    mimeType: "application/pdf",
    sizeBytes: 2048,
    status: "processing",
    failureReason: null,
    canRetry: false,
    pageCount: null,
    chunkCount: null,
    embeddedChunkCount: 0,
    createdAt: new Date("2026-07-29T10:00:00Z"),
    updatedAt: new Date("2026-07-29T10:00:00Z"),
    ...overrides,
  };
}

/** The next poll returns these documents. */
function pollReturns(documents: DocumentSummary[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ documents }),
      } as Response),
    ),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  chat.onFinish = undefined;
  chat.error = undefined;
  nav.pathname = "/w/w1";
  nav.search = "";
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Together, the way the layout composes them: rendering either alone would test
 * a seam the app does not have. */
function workspace({
  documents = [doc()],
  signedIn = true,
  canWrite = true,
  isDemo = false,
  activeChatId = null,
  initialMessages = [],
  chats = [],
}: {
  documents?: DocumentSummary[];
  signedIn?: boolean;
  canWrite?: boolean;
  isDemo?: boolean;
  activeChatId?: string | null;
  initialMessages?: ChatUIMessage[];
  chats?: React.ComponentProps<typeof WorkspaceShell>["chats"];
} = {}) {
  return (
    <WorkspaceShell
      workspaceId="w1"
      initialDocuments={documents}
      chats={chats}
      canWrite={canWrite}
      signedIn={signedIn}
      conversationCap={null}
    >
      <ChatSection
        workspaceId="w1"
        activeChatId={activeChatId}
        initialMessages={initialMessages}
        signedIn={signedIn}
        isDemo={isDemo}
        canWrite={canWrite}
        messageCap={null}
      />
    </WorkspaceShell>
  );
}

function renderWorkspace(options: Parameters<typeof workspace>[0] = {}) {
  return render(workspace(options));
}

const READY = {
  status: "ready",
  chunkCount: 3,
  embeddedChunkCount: 3,
} as const;

describe("the conversation list after a turn", () => {
  it("refetches the server data once an answer has finished", () => {
    // The regression: titles and counts are server-rendered, and nothing told
    // them a turn had happened.
    renderWorkspace({ documents: [doc(READY)] });

    expect(router.refresh).not.toHaveBeenCalled();

    act(() => chat.onFinish?.(FINISHED));

    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it.each(["isAbort", "isError"])(
    "refetches after a turn that ended with %s once the reader leaves, not before",
    (how) => {
      const { unmount } = renderWorkspace({ documents: [doc(READY)] });

      chat.onFinish?.({ ...FINISHED, [how]: true });
      expect(router.refresh).not.toHaveBeenCalled();

      unmount();
      expect(router.refresh).toHaveBeenCalledOnce();
    },
  );

  it("refetches when leaving is what cut the turn short", () => {
    const { unmount } = renderWorkspace({ documents: [doc(READY)] });
    unmount();
    expect(router.refresh).not.toHaveBeenCalled();

    // `useChat` stops the stream as it unmounts, and reports it afterwards.
    chat.onFinish?.({ ...FINISHED, isAbort: true });

    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("does not refetch for a guest, who has no stored conversation", () => {
    // Guest turns are never written down, so a refetch would re-render the same
    // markup and spend a request saying nothing changed.
    const { unmount } = renderWorkspace({
      documents: [doc(READY)],
      signedIn: false,
    });

    act(() => chat.onFinish?.(FINISHED));
    chat.onFinish?.({ ...FINISHED, isAbort: true });
    unmount();

    expect(router.refresh).not.toHaveBeenCalled();
  });
});

describe("chat follows the document list", () => {
  it("opens the composer when a processing document becomes ready", async () => {
    // The regression, and why `hasReadyDocuments` crosses a context rather than
    // being server-rendered: computed there, chat kept the value it was born
    // with and stayed on "Nothing to search yet" until a reload.
    pollReturns([
      doc({ status: "ready", chunkCount: 3, embeddedChunkCount: 3 }),
    ]);
    renderWorkspace({ documents: [doc({ status: "processing" })] });

    expect(screen.getByText(/nothing to search yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    // One poll interval.
    await vi.advanceTimersByTimeAsync(2_000);

    await waitFor(() => {
      expect(
        screen.getByRole("textbox", { name: /ask a question/i }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText(/nothing to search yet/i),
    ).not.toBeInTheDocument();
  });

  it("says there is nothing to search while a document is still processing", () => {
    renderWorkspace({ documents: [doc({ status: "processing" })] });

    // Every question here would retrieve nothing and get the same refusal,
    // which reads like a broken feature rather than an unfinished upload.
    expect(screen.getByText(/nothing to search yet/i)).toBeInTheDocument();
  });

  it("offers the composer immediately when a document is already ready", () => {
    renderWorkspace({ documents: [doc({ status: "ready", chunkCount: 3 })] });

    expect(
      screen.getByRole("textbox", { name: /ask a question/i }),
    ).toBeInTheDocument();
  });

  it("renders both sections under their own headings", () => {
    renderWorkspace({ documents: [doc({ status: "ready" })] });

    expect(
      screen.getByRole("heading", { level: 2, name: /documents/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /ask/i }),
    ).toBeInTheDocument();
  });

  it("hides the upload control from a read-only visitor and explains why", () => {
    renderWorkspace({
      documents: [doc({ status: "ready" })],
      canWrite: false,
      signedIn: false,
    });

    expect(
      screen.queryByRole("button", { name: /drop files here/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/this workspace is read-only/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /sign in to upload/i }),
    ).toBeInTheDocument();
  });

  /* Signed in *and* unable to write — the demo's combination, and the one no
     test covered. ADR 040. */
  it("offers no conversations on a workspace the signed-in reader cannot write", () => {
    renderWorkspace({
      documents: [doc({ status: "ready" })],
      canWrite: false,
      isDemo: true,
    });

    expect(
      screen.queryByRole("heading", { level: 2, name: /conversations/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /new conversation/i }),
    ).not.toBeInTheDocument();
  });

  it("still offers conversations on a workspace the reader can write", () => {
    renderWorkspace({ documents: [doc({ status: "ready" })] });

    expect(
      screen.getByRole("button", { name: /new conversation/i }),
    ).toBeInTheDocument();
  });
});

describe("when the open conversation goes away", () => {
  const answered: ChatUIMessage[] = [
    { id: "m1", role: "user", parts: [{ type: "text", text: "A question" }] },
  ];

  it("clears the transcript when the last conversation is deleted", () => {
    // The regression: `useChat` seeds once, so handing it an empty list left
    // the deleted conversation's messages on screen.
    const { rerender } = renderWorkspace({
      documents: [doc(READY)],
      activeChatId: "chat-1",
      initialMessages: answered,
    });
    expect(screen.getByText("A question")).toBeInTheDocument();

    rerender(workspace({ documents: [doc(READY)] }));

    expect(screen.queryByText("A question")).not.toBeInTheDocument();
    // The empty state's own line: "Ask a question…" also labels the composer.
    expect(screen.getByText(/answers cite the passages/i)).toBeInTheDocument();
  });

  it("shows the newly opened conversation when switching between them", () => {
    // The same defect from the other side, and the worse one: another
    // conversation's transcript.
    const { rerender } = renderWorkspace({
      documents: [doc(READY)],
      activeChatId: "chat-1",
      initialMessages: answered,
    });

    rerender(
      workspace({
        documents: [doc(READY)],
        activeChatId: "chat-2",
        initialMessages: [
          {
            id: "m2",
            role: "user",
            parts: [{ type: "text", text: "Another question" }],
          },
        ],
      }),
    );

    expect(screen.queryByText("A question")).not.toBeInTheDocument();
    expect(screen.getByText("Another question")).toBeInTheDocument();
  });
});

describe("a workspace's first conversation", () => {
  const box = () => screen.getByRole("textbox", { name: /ask a question/i });

  /** One question asked and the next being typed, before any refresh. */
  async function askAndType() {
    const { rerender } = renderWorkspace({ documents: [doc(READY)] });
    await userEvent.type(box(), "A question{Enter}A draft");

    return {
      questionId: chat.sendMessage.mock.lastCall![0].id,
      refresh: (activeChatId: string | null, ...questionIds: string[]) =>
        rerender(
          workspace({
            documents: [doc(READY)],
            activeChatId,
            initialMessages: questionIds.map((id) => ({
              id,
              role: "user",
              parts: [{ type: "text", text: "Stored" }],
            })),
          }),
        ),
    };
  }

  it("leaves the draft and the keyboard alone when it gets its id", async () => {
    const { questionId, refresh } = await askAndType();

    act(() => chat.onFinish?.(FINISHED));
    refresh("chat-1", questionId);

    expect(box()).toHaveValue("A draft");
    expect(box()).toHaveFocus();
  });

  it("does the same when the next question is already on its way", async () => {
    const { questionId, refresh } = await askAndType();

    act(() => chat.onFinish?.(FINISHED));
    await userEvent.type(box(), "{Enter}Another draft");
    refresh("chat-1", questionId);

    expect(box()).toHaveValue("Another draft");
  });

  it("does the same while its question is not stored yet", async () => {
    // Changing the theme refreshes the page too, and can do it at any time.
    const { refresh } = await askAndType();

    refresh("chat-1");

    expect(box()).toHaveValue("A draft");
  });

  it.each([
    ["another tab has begun", () => [crypto.randomUUID()]],
    ["another tab has gone on with", (id: string) => [id, crypto.randomUUID()]],
  ])("is read from the server when it is one that %s", async (_who, ids) => {
    const { questionId, refresh } = await askAndType();

    const stored = ids(questionId);
    refresh("chat-1", ...stored);

    expect(box()).toHaveValue("");
    expect(screen.getAllByText("Stored")).toHaveLength(stored.length);
  });

  it("is not an empty one, once its question is stored", async () => {
    const { refresh } = await askAndType();

    act(() => chat.onFinish?.(FINISHED));
    refresh("chat-2");

    expect(box()).toHaveValue("");
  });

  it("is cleared like any other when it is deleted", async () => {
    const { questionId, refresh } = await askAndType();
    refresh("chat-1", questionId);

    refresh(null);

    expect(box()).toHaveValue("");
    // Back all the same, it is read from the server: that panel asked nothing.
    refresh("chat-1", questionId);
    expect(screen.getByText("Stored")).toBeInTheDocument();
  });
});

describe("the conversation the list marks as open", () => {
  // A layout is never given the `chatId` segment, so this comes from the URL.
  it("takes the one the URL names", () => {
    nav.pathname = "/w/w1/c/chat-2";

    renderWorkspace({
      documents: [doc(READY)],
      chats: [
        {
          id: "chat-1",
          title: "First",
          updatedAt: new Date(),
          messageCount: 2,
        },
        {
          id: "chat-2",
          title: "Second",
          updatedAt: new Date(),
          messageCount: 4,
        },
      ],
    });

    expect(screen.getByRole("link", { name: /Second/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("falls back to the most recent when the URL names none", () => {
    // `/w/<id>` opens the last-used conversation, and `listChats` is ordered by
    // `updatedAt` descending — so the first row is the one the page opened.
    renderWorkspace({
      documents: [doc(READY)],
      chats: [
        {
          id: "chat-1",
          title: "First",
          updatedAt: new Date(),
          messageCount: 2,
        },
        {
          id: "chat-2",
          title: "Second",
          updatedAt: new Date(),
          messageCount: 4,
        },
      ],
    });

    expect(screen.getByRole("link", { name: /First/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});

describe("a delete or retry that fails", () => {
  /** The action's answer for a DELETE or a retry, and the list for every poll,
   * or the poll refused too, as every route answers once a session has ended. */
  function serverAnswers(
    action: () => Promise<Response>,
    documents: DocumentSummary[] | "refused",
  ) {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) =>
        init?.method === "DELETE" || init?.method === "POST"
          ? action()
          : documents === "refused"
            ? refused(404, "Workspace not found.")()
            : Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ documents }),
              } as Response),
      ),
    );
  }

  const refused = (status: number, error: string) => () =>
    Promise.resolve({
      ok: false,
      status,
      json: () => Promise.resolve({ error }),
    } as Response);

  const unreachable = () => Promise.reject(new TypeError("Failed to fetch"));

  const RELOAD_TO_CHECK =
    "Reload the page to check. If you signed out in another tab, sign in again.";

  const failed = doc({
    status: "failed",
    failureReason: "embedding_unavailable",
    canRetry: true,
    chunkCount: 3,
  });

  async function deleteHandbook() {
    await userEvent.click(
      screen.getByRole("button", { name: "Delete handbook.pdf" }),
    );
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      }),
    );
  }

  it("keeps a refused delete on screen, with the server's reason", async () => {
    serverAnswers(refused(500, "The database is unavailable."), [doc(READY)]);
    renderWorkspace({ documents: [doc(READY)] });

    await deleteHandbook();

    const notice = (
      await screen.findByText("That document is still here")
    ).closest('[role="alert"]');
    expect(notice).toHaveTextContent("The database is unavailable.");
    expect(screen.getByText("handbook.pdf")).toBeInTheDocument();
  });

  it("says nothing was deleted when the server cannot be reached", async () => {
    serverAnswers(unreachable, [doc(READY)]);
    renderWorkspace({ documents: [doc(READY)] });

    await deleteHandbook();

    expect(
      await screen.findByText(
        "Could not reach the server, so nothing was deleted.",
      ),
    ).toBeInTheDocument();
  });

  const done = () => Promise.resolve({ ok: true, status: 204 } as Response);

  const notFound = () =>
    Promise.resolve({
      ok: false,
      status: 404,
      json: () => Promise.resolve(DOCUMENT_NOT_FOUND),
    } as Response);

  it.each([
    ["it was already deleted", notFound, []],
    ["it was already deleted and the list is refused", notFound, "refused"],
    ["it is deleted but the list is refused", done, "refused"],
    ["it is deleted but the reply is lost", unreachable, []],
    ["it is deleted but the server then fails", refused(500, "Down."), []],
  ] satisfies [string, () => Promise<Response>, [] | "refused"][])(
    "takes the document away when %s",
    async (_when, action, listed) => {
      serverAnswers(action, listed);
      renderWorkspace({ documents: [doc(READY)] });

      await deleteHandbook();

      expect(
        await screen.findByText("Nothing to search yet."),
      ).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(
        "handbook.pdf was deleted.",
      );
      expect(screen.queryByText("handbook.pdf")).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("claims neither outcome when the list cannot settle it, in one message", async () => {
    serverAnswers(unreachable, "refused");
    renderWorkspace({ documents: [doc(READY)] });

    await deleteHandbook();

    const notice = (
      await screen.findByText("That document may still be here")
    ).closest('[role="alert"]');
    expect(notice).toHaveTextContent(
      "Could not reach the server. Reload the page to check.",
    );
    expect(screen.getByText("handbook.pdf")).toBeInTheDocument();
    expect(screen.queryByText(/status updates paused/i)).toBeNull();
  });

  it("takes away a document that a retry finds already deleted", async () => {
    serverAnswers(notFound, []);
    renderWorkspace({ documents: [failed] });

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.queryByText("handbook.pdf")).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the newer of two lists when the older one arrives last", async () => {
    const lists: ((documents: DocumentSummary[]) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            lists.push((documents) => resolve(Response.json({ documents })));
          }),
      ),
    );
    const processing = doc();
    const uploaded = doc({ ...READY, id: "doc-2", filename: "second.md" });
    renderWorkspace({ documents: [processing] });

    await act(() => vi.advanceTimersByTimeAsync(4_000));
    await act(async () => {
      lists[1]!([doc(READY), uploaded]);
      await Promise.resolve();
    });
    await screen.findByText("second.md");
    await act(async () => {
      lists[0]!([processing]);
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText("second.md")).toBeInTheDocument();
  });

  it("says what to do when a delete was refused because the session ended", async () => {
    serverAnswers(refused(404, "Workspace not found."), "refused");
    renderWorkspace({ documents: [doc(READY)] });

    await deleteHandbook();

    const notice = (
      await screen.findByText("That document is still here")
    ).closest('[role="alert"]');
    expect(notice).toHaveTextContent(RELOAD_TO_CHECK);
    // The server answered, so the page may not say it could not reach it.
    expect(
      screen.queryByText(/could not reach the server/i),
    ).not.toBeInTheDocument();
  });

  it("says what to do when a retry was refused because the session ended", async () => {
    serverAnswers(refused(404, "Workspace not found."), [failed]);
    renderWorkspace({ documents: [failed] });

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText(RELOAD_TO_CHECK)).toBeInTheDocument();
    expect(screen.queryByText("Workspace not found.")).not.toBeInTheDocument();
  });

  it("gives a refused retry the server's reason", async () => {
    serverAnswers(refused(409, "Only a failed document can be retried."), [
      failed,
    ]);
    renderWorkspace({ documents: [failed] });

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByText("Only a failed document can be retried."),
    ).toBeInTheDocument();
  });

  it("says nothing was retried when the server cannot be reached", async () => {
    serverAnswers(unreachable, [failed]);
    renderWorkspace({ documents: [failed] });

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByText(
        "Could not reach the server, so nothing was retried.",
      ),
    ).toBeInTheDocument();
  });

  // Or Back restores the layout as it was before the change (ADR 041).
  describe.each([
    ["a delete", deleteHandbook],
    [
      "a retry",
      () => userEvent.click(screen.getByRole("button", { name: "Retry" })),
    ],
    [
      "an upload",
      () =>
        userEvent.upload(
          document.querySelector<HTMLInputElement>('input[type="file"]')!,
          new File(["Grounded."], "notes.md", { type: "text/markdown" }),
        ),
    ],
  ])("the layout after %s", (_what, act) => {
    it("is re-rendered when the reader leaves, and not before", async () => {
      serverAnswers(done, []);
      const { unmount } = renderWorkspace({ documents: [failed] });
      await act();
      await waitFor(() => {
        expect(screen.queryByText("handbook.pdf")).not.toBeInTheDocument();
      });
      expect(router.refresh).not.toHaveBeenCalled();

      unmount();

      expect(router.refresh).toHaveBeenCalledOnce();
    });

    it("is left alone when it failed", async () => {
      serverAnswers(refused(500, "Down."), [failed]);
      const { unmount } = renderWorkspace({ documents: [failed] });
      await act();
      await screen.findByText("Down.");

      unmount();

      expect(router.refresh).not.toHaveBeenCalled();
    });
  });

  it("re-renders the layout for a delete confirmed after the reader has left", async () => {
    let confirm!: () => void;
    serverAnswers(
      () =>
        new Promise((resolve) => {
          confirm = () => void done().then(resolve);
        }),
      [],
    );
    const { unmount } = renderWorkspace({ documents: [doc(READY)] });
    await deleteHandbook();
    unmount();
    expect(router.refresh).not.toHaveBeenCalled();

    confirm();

    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });

  it("keeps the message through a poll, and drops it with its document", async () => {
    const processing = doc({
      id: "doc-2",
      filename: "notes.md",
      chunkCount: 3,
      embeddedChunkCount: 0,
    });
    serverAnswers(refused(500, "The database is unavailable."), [
      failed,
      { ...processing, embeddedChunkCount: 1 },
    ]);
    renderWorkspace({ documents: [failed, processing] });

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("The database is unavailable.");

    // Waiting on the poll's own change, so the check below follows its render.
    await vi.advanceTimersByTimeAsync(2_000);
    await screen.findByText("Processing 1/3");
    expect(
      screen.getByText("The database is unavailable."),
    ).toBeInTheDocument();

    serverAnswers(refused(500, "The database is unavailable."), [processing]);
    await vi.advanceTimersByTimeAsync(2_000);
    await waitFor(() => {
      expect(screen.queryByText("handbook.pdf")).not.toBeInTheDocument();
    });

    expect(
      screen.queryByText("The database is unavailable."),
    ).not.toBeInTheDocument();
  });
});

describe("what a delete leaves the keyboard and a screen reader", () => {
  const twin = doc({ ...READY, id: "doc-2" });
  const heading = () => screen.getByRole("heading", { name: "Documents" });
  const announced = () => screen.getByRole("status");

  /** A server that answers each DELETE when told to, and lists what is left. */
  function answeringLater(documents: DocumentSummary[]) {
    const server = {
      held: documents,
      settle: undefined as undefined | ((ok: boolean) => void),
    };

    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) =>
        init?.method === "DELETE"
          ? new Promise<Response>((resolve, reject) => {
              server.settle = (ok) => {
                if (!ok) return reject(new TypeError("Failed to fetch"));
                const id = url.split("/").pop();
                server.held = server.held.filter((held) => held.id !== id);
                resolve(new Response(null, { status: 204 }));
              };
            })
          : Promise.resolve(Response.json({ documents: server.held })),
      ),
    );

    return server;
  }

  const deleteButton = () =>
    screen.getAllByRole("button", { name: "Delete handbook.pdf" })[0]!;

  /** The dialog has closed and given its focus back, and the request is out. */
  async function startDelete() {
    await userEvent.click(deleteButton());
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      }),
    );
    await waitFor(() => expect(deleteButton()).toHaveFocus());
  }

  it("moves to the heading when the row goes, and says what was deleted", async () => {
    const server = answeringLater([doc(READY)]);
    renderWorkspace({ documents: [doc(READY)] });

    await startDelete();
    const focus = vi.spyOn(heading(), "focus");
    act(() => server.settle!(true));

    await waitFor(() => expect(heading()).toHaveFocus());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    expect(announced()).toHaveTextContent("handbook.pdf was deleted.");
    // The dialog that is still closing hides whatever does not carry it.
    expect(announced()).toHaveAttribute("aria-live", "polite");
  });

  it("does not move to the heading on arrival, nor with a later list", async () => {
    pollReturns([doc(READY)]);
    renderWorkspace({ documents: [doc()] });
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    await screen.findByText(/3 passages/);

    expect(document.body).toHaveFocus();
  });

  it("stays on the button when the delete fails", async () => {
    const server = answeringLater([doc(READY)]);
    renderWorkspace({ documents: [doc(READY)] });

    await startDelete();
    act(() => server.settle!(false));

    await screen.findByText("That document is still here");
    expect(deleteButton()).toHaveFocus();
    expect(announced()).toBeEmptyDOMElement();
  });

  it("stays where the reader has gone since", async () => {
    const server = answeringLater([doc(READY), twin]);
    renderWorkspace({ documents: [doc(READY), twin] });

    await startDelete();
    const composer = screen.getByRole("textbox", { name: /ask a question/i });
    await userEvent.click(composer);
    act(() => server.settle!(true));

    await waitFor(() => {
      expect(announced()).toHaveTextContent("handbook.pdf was deleted.");
    });
    expect(composer).toHaveFocus();
  });

  it("stays with a reader who has clicked into text since, where nothing has focus", async () => {
    const server = answeringLater([doc(READY)]);
    renderWorkspace({ documents: [doc(READY)] });

    await startDelete();
    await userEvent.click(heading());
    act(() => heading().blur());
    act(() => server.settle!(true));

    await waitFor(() => {
      expect(announced()).toHaveTextContent("handbook.pdf was deleted.");
    });
    expect(document.body).toHaveFocus();
  });

  it("stays on Retry while it runs, and moves to its row once it has worked", async () => {
    const failed = { status: "failed", canRetry: true } as const;
    let accept!: () => void;
    const post = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          accept = () => resolve(new Response(null, { status: 202 }));
        }),
    );
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? post()
        : Promise.resolve(Response.json({ documents: [doc()] })),
    );
    renderWorkspace({ documents: [doc(failed)] });
    const retry = screen.getByRole("button", { name: "Retry" });
    const row = retry.closest("li");

    await userEvent.click(retry);
    await userEvent.click(retry);
    expect(post).toHaveBeenCalledOnce();
    // Not `disabled`: a browser takes the focus off such a button, jsdom does not.
    expect(retry).toBeEnabled();
    expect(retry).toHaveAttribute("aria-disabled", "true");
    act(() => accept());

    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(row).toHaveFocus();
  });

  it("stays with a reader who has clicked into text since a retry", async () => {
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === "POST"
          ? new Response(null, { status: 202 })
          : Response.json({ documents: [doc(), twin] }),
      ),
    );
    renderWorkspace({
      documents: [doc({ status: "failed", canRetry: true }), twin],
    });
    const retry = screen.getByRole("button", { name: "Retry" });

    fireEvent.click(retry);
    retry.blur();

    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(document.body).toHaveFocus();
  });

  it("asks nothing twice while it is deleting, and holds up no other row", async () => {
    answeringLater([doc(READY), twin]);
    renderWorkspace({ documents: [doc(READY), twin] });

    await startDelete();
    await userEvent.click(deleteButton());

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button", { name: "Delete handbook.pdf" })
        .map((button) => button.getAttribute("aria-disabled")),
    ).toEqual(["true", "false"]);
  });

  it("stops saying so once something is uploaded", async () => {
    const server = answeringLater([doc(READY)]);
    renderWorkspace({ documents: [doc(READY)] });
    await startDelete();
    act(() => server.settle!(true));
    await waitFor(() => expect(announced()).not.toBeEmptyDOMElement());

    await userEvent.upload(
      document.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File(["Grounded."], "handbook.md", { type: "text/markdown" }),
    );

    await waitFor(() => expect(announced()).toBeEmptyDOMElement());
  });

  it("announces a second delete of the same name", async () => {
    const server = answeringLater([doc(READY), twin]);
    renderWorkspace({ documents: [doc(READY), twin] });

    await startDelete();
    act(() => server.settle!(true));
    await waitFor(() => expect(announced()).not.toBeEmptyDOMElement());

    await startDelete();
    expect(announced()).toBeEmptyDOMElement();
    act(() => server.settle!(true));
    await waitFor(() => {
      expect(announced()).toHaveTextContent("handbook.pdf was deleted.");
    });
  });
});

describe("an open source whose document is deleted", () => {
  const TEXT = "Travel policy. Expenses are reimbursed within 30 days.";

  const SOURCE: ChatSource = {
    marker: 1,
    chunkId: "chunk-1",
    documentId: "doc-1",
    filename: "handbook.pdf",
    pageNumber: 3,
    charStart: 15,
    charEnd: 54,
    quote: "Expenses are reimbursed within 30 days.",
  };

  const cited: ChatUIMessage[] = [
    {
      id: "m1",
      role: "user",
      parts: [{ type: "text", text: "How fast are refunds?" }],
    },
    {
      id: "m2",
      role: "assistant",
      parts: [
        { type: "data-sources", id: "sources", data: [SOURCE] },
        { type: "text", text: "Within a month [1]." },
      ],
    },
  ];

  const rota = doc({ ...READY, id: "doc-2", filename: "rota.pdf" });

  beforeEach(() => {
    // jsdom has no layout, so scrollIntoView is not implemented on elements.
    Element.prototype.scrollIntoView = vi.fn();
  });

  const answer = (status: number, body: unknown) =>
    Promise.resolve({
      ok: status < 400,
      status,
      json: () => Promise.resolve(body),
    } as Response);

  function serverHolding(documents: DocumentSummary[]) {
    const server = {
      held: documents,
      signedOut: false,
      remove(id?: string): Promise<Response> {
        server.held = server.held.filter((document) => document.id !== id);
        return answer(200, {});
      },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        const id = url.split("/").pop();
        if (server.signedOut) {
          return answer(404, { error: "Workspace not found." });
        }
        if (init?.method === "DELETE") return server.remove(id);
        if (url === "/api/w/w1/documents") {
          return answer(200, { documents: server.held });
        }
        return server.held.some((document) => document.id === id)
          ? answer(200, { document: { contentText: TEXT } })
          : answer(404, DOCUMENT_NOT_FOUND);
      }),
    );

    return server;
  }

  function renderCited(documents: DocumentSummary[]) {
    renderWorkspace({
      documents,
      activeChatId: "chat-1",
      initialMessages: cited,
    });
  }

  async function open(name: string) {
    await userEvent.click(await screen.findByRole("button", { name }));
    const panel = await screen.findByRole("dialog");
    await within(panel).findByText(/Travel policy\./);
    return panel;
  }

  const openCitation = () => open("Citation 1: handbook.pdf, page 3");

  async function deleteDocument(filename: string) {
    await userEvent.click(
      screen.getByRole("button", { name: `Delete ${filename}` }),
    );
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Delete",
      }),
    );
  }

  it.each([
    ["a citation", openCitation],
    ["the document itself", () => open("handbook.pdf")],
  ])("says so once the delete succeeds, for %s", async (_what, openIt) => {
    serverHolding([doc(READY)]);
    renderCited([doc(READY)]);
    const panel = await openIt();

    await deleteDocument("handbook.pdf");

    expect(
      await within(panel).findByText("This document has been deleted."),
    ).toBeInTheDocument();
    // The status line says it already.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closes to the Documents heading when its row is gone", async () => {
    serverHolding([doc(READY)]);
    renderCited([doc(READY)]);
    const panel = await open("handbook.pdf");
    await deleteDocument("handbook.pdf");
    await within(panel).findByText("This document has been deleted.");

    act(() => within(panel).getByRole("region").focus());
    await userEvent.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "Documents" })).toHaveFocus();
  });

  it("closes to the chat when its citation is in another conversation", async () => {
    serverHolding([doc(READY)]);
    const shown = { documents: [doc(READY)], initialMessages: cited };
    const { rerender } = renderWorkspace({ ...shown, activeChatId: "chat-1" });
    const panel = await openCitation();

    rerender(
      workspace({ ...shown, activeChatId: "chat-2", initialMessages: [] }),
    );
    act(() => within(panel).getByRole("region").focus());
    await userEvent.keyboard("{Escape}");

    expect(screen.getByRole("heading", { name: "Ask" })).toHaveFocus();
  });

  it("says so when the document is deleted in another tab", async () => {
    const processing = { ...rota, status: "processing" as const };
    const server = serverHolding([doc(READY), processing]);
    renderCited([doc(READY), processing]);
    const panel = await openCitation();

    server.held = [processing];
    await act(() => vi.advanceTimersByTimeAsync(2_000));

    expect(
      await within(panel).findByText("This document has been deleted."),
    ).toBeInTheDocument();
  });

  it("tells the list when it is the first to hear of a delete", async () => {
    const server = serverHolding([doc(READY), rota]);
    renderCited([doc(READY), rota]);
    server.held = [rota];

    await userEvent.click(
      await screen.findByRole("button", { name: "handbook.pdf" }),
    );

    await screen.findByText("This document has been deleted.");
    expect(
      screen.queryByRole("button", { name: "Delete handbook.pdf" }),
    ).not.toBeInTheDocument();
  });

  it("is not quoted by a copied answer once it is deleted", async () => {
    // `setup` is what gives jsdom a clipboard.
    const user = userEvent.setup();
    serverHolding([doc(READY)]);
    renderCited([doc(READY)]);
    const copy = async () => {
      await user.click(
        await screen.findByRole("button", { name: /^Copy the answer/ }),
      );
      return navigator.clipboard.readText();
    };
    expect(await copy()).toContain(SOURCE.quote);

    await deleteDocument("handbook.pdf");
    await screen.findByText("No documents yet");
    // Its button says "Copied" for a while.
    await act(() => vi.advanceTimersByTimeAsync(2_000));

    expect(await copy()).toMatch(/\[1\] handbook\.pdf, page 3$/);
  });

  it("opens a document uploaded in another tab, which this page never listed", async () => {
    serverHolding([doc(READY), rota]);
    renderCited([rota]);

    const panel = await openCitation();

    expect(within(panel).getByText(/Travel policy\./)).toBeInTheDocument();
  });

  it("stays as it was when another document is deleted", async () => {
    serverHolding([doc(READY), rota]);
    renderCited([doc(READY), rota]);
    const panel = await openCitation();

    await deleteDocument("rota.pdf");

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Delete rota.pdf" }),
      ).not.toBeInTheDocument();
    });
    expect(within(panel).getByText(/Travel policy\./)).toBeInTheDocument();
  });

  it.each([
    ["the session has ended", { signedOut: true }],
    ["the server refuses", { remove: () => answer(500, { error: "Down." }) }],
    [
      "the server cannot be reached",
      { remove: () => Promise.reject(new TypeError("Failed to fetch")) },
    ],
  ])("stays as it was when %s", async (_why, change) => {
    const server = serverHolding([doc(READY)]);
    renderCited([doc(READY)]);
    const panel = await openCitation();

    Object.assign(server, change);
    await deleteDocument("handbook.pdf");

    expect(
      await screen.findByText("That document is still here"),
    ).toBeInTheDocument();
    expect(within(panel).getByText(/Travel policy\./)).toBeInTheDocument();
  });
});

describe("an open citation whose answer goes", () => {
  const exchange = (n: number): ChatUIMessage[] => [
    {
      id: `q${n}`,
      role: "user",
      parts: [{ type: "text", text: `Question ${n}?` }],
    },
    {
      id: `a${n}`,
      role: "assistant",
      parts: [
        {
          type: "data-sources",
          id: "sources",
          data: [
            {
              marker: 1,
              chunkId: `chunk-${n}`,
              documentId: "doc-1",
              filename: "handbook.pdf",
              pageNumber: n,
              charStart: 0,
              charEnd: 9,
              quote: "Grounded.",
            },
          ],
        },
        { type: "text", text: `Answer ${n} [1].` },
      ],
    },
  ];

  const chats = ["First", "Second"].map((title, index) => ({
    id: `chat-${index + 1}`,
    title,
    updatedAt: new Date("2026-07-29T10:00:00Z"),
    messageCount: 4,
  }));

  const press = async (name: string | RegExp) =>
    userEvent.click(await screen.findByRole("button", { name }));

  async function deleteExchange(n: number) {
    await press(new RegExp(`^Delete the exchange starting “Question ${n}`));
    await press("Delete exchange");
  }

  async function editQuestion(n: number) {
    await press(new RegExp(`^Edit the question “Question ${n}`));
    await press("Ask again");
  }

  async function deleteConversation(title: string) {
    await press(`Delete ${title}`);
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: /delete/i,
      }),
    );
  }

  /** The second answer's citation is open, in the first conversation. */
  async function openSecondCitation(name = "Citation 1: handbook.pdf, page 2") {
    pollReturns([doc(READY)]);
    Element.prototype.scrollIntoView = vi.fn();
    renderWorkspace({
      documents: [doc(READY)],
      activeChatId: "chat-1",
      initialMessages: [...exchange(1), ...exchange(2)],
      chats,
    });
    await press(name);
    await screen.findByRole("dialog");
  }

  beforeEach(() => {
    actions.deleteConversationTurn.mockResolvedValue({ deleted: true });
    actions.clearFromTurn.mockResolvedValue({ cleared: true });
  });

  it.each([
    ["its exchange is deleted", () => deleteExchange(2)],
    ["its question is edited", () => editQuestion(2)],
    ["a question above it is edited", () => editQuestion(1)],
    ["its conversation is deleted", () => deleteConversation("First")],
  ])("closes the panel when %s", async (_what, act) => {
    await openSecondCitation();

    await act();

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("closes the panel when its half-finished answer is asked for again", async () => {
    chat.error = new Error("lost");
    await openSecondCitation();

    await press("Retry");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it.each([
    ["another exchange is deleted", () => deleteExchange(1)],
    ["another conversation is deleted", () => deleteConversation("Second")],
  ])("leaves it open when %s", async (_what, act) => {
    await openSecondCitation();

    await act();
    await waitFor(() => {
      expect(router.refresh).toHaveBeenCalled();
    });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("leaves it open when nothing was deleted", async () => {
    actions.deleteConversationTurn.mockResolvedValue({ deleted: false });
    await openSecondCitation();

    await deleteExchange(2);

    await screen.findByText("That exchange is still here");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes with a conversation that was not listed when it was opened", async () => {
    pollReturns([doc(READY)]);
    Element.prototype.scrollIntoView = vi.fn();
    const first = { documents: [doc(READY)], initialMessages: exchange(1) };
    const { rerender } = renderWorkspace(first);
    await press("Citation 1: handbook.pdf, page 1");
    await screen.findByRole("dialog");

    rerender(workspace({ ...first, activeChatId: "chat-1", chats }));
    await deleteConversation("First");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("leaves a document opened from the list alone", async () => {
    await openSecondCitation("handbook.pdf");

    await deleteExchange(2);
    await deleteConversation("First");
    await waitFor(() => {
      expect(router.push).toHaveBeenCalled();
    });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});

describe("what a reader meets first", () => {
  const sections = () =>
    screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);

  it("puts the question first where the reader cannot upload", () => {
    renderWorkspace({ documents: [doc(READY)], canWrite: false });

    expect(sections()[0]).toMatch(/ask/i);
  });

  it("keeps the documents first where the reader can", () => {
    renderWorkspace({ documents: [doc(READY)] });

    expect(sections()[0]).toMatch(/documents/i);
  });
});
