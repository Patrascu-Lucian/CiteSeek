import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatSource, ChatUIMessage } from "@/lib/ai/types";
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

/** The action reaches Auth.js through `authorizeWorkspace`, which has no server
 * to run in here. Its own behaviour is covered in `actions.integration.test.ts`. */
vi.mock("@/lib/chats/actions", () => ({ createConversation: vi.fn() }));

/** The stub keeps `onFinish` so a test can end a turn — the event this reacts to. */
const chat = vi.hoisted(() => ({
  onFinish: undefined as (() => void) | undefined,
}));

vi.mock("@ai-sdk/react", async () => {
  const { useState } = await import("react");

  return {
    useChat: (options: {
      onFinish?: () => void;
      messages?: readonly unknown[];
    }) => {
      chat.onFinish = options.onFinish;

      // `useState`, not the prop returned directly: the real `useChat` seeds
      // once per mount, and a mock that echoed the prop would pass the tests
      // below whether or not the transcript follows the conversation.
      const [messages] = useState(options.messages ?? []);

      return {
        messages,
        status: "ready",
        error: undefined,
        sendMessage: vi.fn(),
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

    chat.onFinish?.();

    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("does not refetch for a guest, who has no stored conversation", () => {
    // Guest turns are never written down, so a refetch would re-render the same
    // markup and spend a request saying nothing changed.
    renderWorkspace({ documents: [doc(READY)], signedIn: false });

    chat.onFinish?.();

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

  it("says nothing when the document was already deleted elsewhere", async () => {
    serverAnswers(refused(404, "Document not found."), []);
    renderWorkspace({ documents: [doc(READY)] });

    await deleteHandbook();

    await waitFor(() => {
      expect(screen.queryByText("handbook.pdf")).not.toBeInTheDocument();
    });
    expect(
      screen.queryByText("That document is still here"),
    ).not.toBeInTheDocument();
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

  /** A document still held answers with its text, and a deleted one with the
   * route's 404. */
  function serverHolding(documents: DocumentSummary[]) {
    let held = documents;

    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        const id = url.split("/").pop();
        if (init?.method === "DELETE") {
          held = held.filter((document) => document.id !== id);
          return answer(200, {});
        }
        if (url === "/api/w/w1/documents") {
          return answer(200, { documents: held });
        }
        return held.some((document) => document.id === id)
          ? answer(200, { document: { contentText: TEXT } })
          : answer(404, { error: "Document not found." });
      }),
    );
  }

  async function openCitation() {
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Citation 1: handbook.pdf, page 3",
      }),
    );
    const panel = await screen.findByRole("dialog");
    await within(panel).findByText(/Travel policy\./);
    return panel;
  }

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

  it("says so once the delete succeeds, as a reload would", async () => {
    serverHolding([doc(READY)]);
    renderWorkspace({
      documents: [doc(READY)],
      activeChatId: "chat-1",
      initialMessages: cited,
    });
    const panel = await openCitation();

    await deleteDocument("handbook.pdf");

    expect(
      await within(panel).findByText("This document has been deleted."),
    ).toBeInTheDocument();
  });

  it("stays as it was when another document is deleted", async () => {
    serverHolding([doc(READY), rota]);
    renderWorkspace({
      documents: [doc(READY), rota],
      activeChatId: "chat-1",
      initialMessages: cited,
    });
    const panel = await openCitation();

    await deleteDocument("rota.pdf");

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Delete rota.pdf" }),
      ).not.toBeInTheDocument();
    });
    expect(within(panel).getByText(/Travel policy\./)).toBeInTheDocument();
  });

  it("stays as it was when the delete cannot be confirmed", async () => {
    // A session that ended makes every route answer 404, the delete included.
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) =>
        init === undefined && url.endsWith("/doc-1")
          ? answer(200, { document: { contentText: TEXT } })
          : answer(404, { error: "Workspace not found." }),
      ),
    );
    renderWorkspace({
      documents: [doc(READY)],
      activeChatId: "chat-1",
      initialMessages: cited,
    });
    const panel = await openCitation();

    await deleteDocument("handbook.pdf");

    expect(
      await screen.findByText("That document is still here"),
    ).toBeInTheDocument();
    expect(within(panel).getByText(/Travel policy\./)).toBeInTheDocument();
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
