import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatSource, ChatUIMessage } from "@/lib/ai/types";

import { ChatPanel } from "./chat-panel";

/** A Server Action module: importing it for real pulls the database into a jsdom
 * test. Its behavior is covered in `actions.integration.test.ts`. */
vi.mock("@/lib/chats/actions", () => ({ deleteConversationTurn: vi.fn() }));

/**
 * `useChat` owns a network connection, so it is replaced here. Everything else —
 * the states, the wiring, the accessible names — is the component's own and runs
 * for real. The route's behavior is covered by its integration tests instead.
 */
type TurnEnd = { isAbort: boolean; isError: boolean };
const FINISHED: TurnEnd = { isAbort: false, isError: false };

const chat = vi.hoisted(() => ({
  messages: [] as ChatUIMessage[],
  status: "ready",
  error: undefined as Error | undefined,
  sendMessage: vi.fn(),
  regenerate: vi.fn(),
  stop: vi.fn(),
  clearError: vi.fn(),
  onFinish: undefined as ((end: TurnEnd) => void) | undefined,
}));

/**
 * The stub captures `onFinish` so a test can fire it. `useChat` owns the
 * connection whose end would normally trigger it, and that connection is exactly
 * what these tests replace.
 */
vi.mock("@ai-sdk/react", () => ({
  useChat: (options: { onFinish?: (end: TurnEnd) => void }) => {
    chat.onFinish = options.onFinish;
    return chat;
  },
}));

const SOURCE: ChatSource = {
  marker: 1,
  chunkId: "chunk-1",
  documentId: "doc-1",
  filename: "handbook.pdf",
  pageNumber: 3,
  charStart: 0,
  charEnd: 10,
  quote: "Expenses are reimbursed within 30 days.",
};

const ANSWER: ChatUIMessage = {
  id: "m2",
  role: "assistant",
  parts: [
    { type: "data-sources", id: "sources", data: [SOURCE] },
    { type: "text", text: "Paid in 30 days [1]." },
  ],
};

beforeEach(() => {
  chat.messages = [];
  chat.status = "ready";
  chat.error = undefined;
  vi.clearAllMocks();
});

function renderPanel(
  hasReadyDocuments = true,
  signedIn = false,
  onTurnComplete?: () => void,
  lifted: {
    onOpenSource?: (source: ChatSource) => void;
    openChunkId?: string | null;
    onTurnCutShort?: () => void;
  } = {},
) {
  render(
    <ChatPanel
      workspaceId="w1"
      hasReadyDocuments={hasReadyDocuments}
      onOpenSource={lifted.onOpenSource ?? (() => undefined)}
      openChunkId={lifted.openChunkId ?? null}
      signedIn={signedIn}
      onTurnComplete={onTurnComplete}
      onTurnCutShort={lifted.onTurnCutShort}
    />,
  );
}

/** What the transport actually hands the client: both a pre-flight 429 and a
 * mid-stream error arrive as an `Error` whose *message is the JSON body*. A bare
 * code would test a shape the component never sees. */
function refusalError(code: "rate_limited" | "capacity_reached") {
  return new Error(JSON.stringify({ error: "…", code }));
}

describe("ChatPanel — states", () => {
  it("explains there is nothing to search before any document is ready", () => {
    // Every question here would retrieve nothing and get the same refusal,
    // which reads like a broken feature rather than an empty one.
    renderPanel(false);

    expect(screen.getByText(/nothing to search yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("invites a first question once a document is ready", () => {
    renderPanel();

    expect(
      screen.getByRole("textbox", { name: /ask a question/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/answers cite the passages/i)).toBeInTheDocument();
  });

  it("announces progress without reading the answer aloud on every token", () => {
    // A live region wrapped around streaming text re-reads the whole answer as
    // each token lands. This announces state instead.
    chat.status = "streaming";
    renderPanel();

    const status = screen.getByText(/writing an answer/i);
    expect(status).toHaveAttribute("aria-live", "polite");
  });

  it("offers a retry when the answer fails", async () => {
    chat.error = new Error("stream broke");
    renderPanel();

    expect(screen.getByRole("alert")).toHaveTextContent(/didn't come through/i);
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));

    // Cleared first, so a second failure re-renders the alert rather than
    // leaving a stale one on screen.
    expect(chat.clearError).toHaveBeenCalledOnce();
    expect(chat.regenerate).toHaveBeenCalledOnce();
  });
});

describe("ChatPanel — refused for capacity", () => {
  it("offers a retry when the refusal is only a burst", async () => {
    chat.error = refusalError("rate_limited");
    renderPanel();

    expect(screen.getByRole("alert")).toHaveTextContent(/wait a moment/i);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(chat.regenerate).toHaveBeenCalledOnce();
  });

  /**
   * The distinction the whole state exists for. Retrying a daily cap cannot
   * work, so a button that invites it teaches the reader the product is broken
   * rather than busy.
   */
  it("offers no retry once the day's capacity is gone", () => {
    chat.error = refusalError("capacity_reached");
    renderPanel();

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/today's capacity/i);
    expect(
      within(alert).queryByRole("button", { name: /try again|retry/i }),
    ).toBeNull();
  });

  it("points a guest at signing in, which genuinely has its own headroom", () => {
    chat.error = refusalError("capacity_reached");
    renderPanel(true, false);

    // Not a consolation link: the global cap reserves room below the guest
    // ceiling, so a signed-in reader really can keep working here.
    expect(
      within(screen.getByRole("alert")).getByRole("link", { name: /sign in/i }),
    ).toHaveAttribute("href", "/sign-in");
  });

  it("does not tell a signed-in user to sign in", () => {
    chat.error = refusalError("capacity_reached");
    renderPanel(true, true);

    const alert = screen.getByRole("alert");
    expect(within(alert).queryByRole("link")).toBeNull();
    expect(alert).toHaveTextContent(/resets within 24 hours/i);
  });

  it("falls back to the generic failure when the body is not a refusal", () => {
    // A dropped connection, an HTML error page, a proxy timeout: none of these
    // are JSON, and none may be reported as a limit the reader did not hit.
    chat.error = new Error("<html>502 Bad Gateway</html>");
    renderPanel();

    expect(screen.getByRole("alert")).toHaveTextContent(/didn't come through/i);
  });
});

describe("ChatPanel — asking", () => {
  it("sends the question and clears the composer", async () => {
    renderPanel();

    await userEvent.type(screen.getByRole("textbox"), "What is the policy?");
    await userEvent.click(screen.getByRole("button", { name: /send/i }));

    /* A uuid, not the SDK's base62: `messages.id` is a uuid column, so a question
       asked this session could not otherwise be named to the server, and editing
       or deleting it failed until a reload. */
    const sent = chat.sendMessage.mock.lastCall?.[0] as {
      id: string;
      role: string;
      parts: unknown[];
    };

    expect(sent.id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(sent.role).toBe("user");
    expect(sent.parts).toEqual([{ type: "text", text: "What is the policy?" }]);
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("says a turn is finished, so a server-rendered list can catch up", () => {
    // The conversation list's titles and message counts come from the database.
    // Without this the count stayed stale until a reload, and the title a first
    // question generates never appeared at all.
    const onTurnComplete = vi.fn();
    const onTurnCutShort = vi.fn();
    renderPanel(true, true, onTurnComplete, { onTurnCutShort });

    chat.onFinish?.(FINISHED);

    expect(onTurnComplete).toHaveBeenCalledOnce();
    expect(onTurnCutShort).not.toHaveBeenCalled();
  });

  it.each(["isError", "isAbort"])(
    "says a turn was cut short, not finished, when it ended with %s",
    (how) => {
      const onTurnComplete = vi.fn();
      const onTurnCutShort = vi.fn();
      renderPanel(true, true, onTurnComplete, { onTurnCutShort });

      chat.onFinish?.({ ...FINISHED, [how]: true });

      expect(onTurnComplete).not.toHaveBeenCalled();
      expect(onTurnCutShort).toHaveBeenCalledOnce();
    },
  );

  it("survives finishing a turn when nobody is listening", () => {
    // Guests are rendered without the callback, and a stream still ends.
    renderPanel(true, false);

    expect(() => {
      chat.onFinish?.(FINISHED);
      chat.onFinish?.({ ...FINISHED, isAbort: true });
    }).not.toThrow();
  });

  it("stops a reply that is still streaming", async () => {
    chat.status = "streaming";
    renderPanel();

    await userEvent.click(screen.getByRole("button", { name: /stop/i }));

    expect(chat.stop).toHaveBeenCalledOnce();
  });
});

describe("ChatPanel — citations", () => {
  // `Answer` is behind a dynamic import, so the first chip waits on Vitest
  // transforming the markdown stack — over the 1s default on a loaded machine.
  const CHIP_TIMEOUT = { timeout: 5_000 };

  // The panel moved up to `WorkspaceShell`, so what this component owes is
  // the citation, not the panel.
  it("reports the citation when a chip is activated", async () => {
    chat.messages = [ANSWER];
    const onOpenSource = vi.fn();
    renderPanel(true, false, undefined, { onOpenSource });

    await userEvent.click(
      await screen.findByRole("button", { name: /^Citation 1/ }, CHIP_TIMEOUT),
    );

    expect(onOpenSource).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "handbook.pdf", marker: 1 }),
      "Paid in 30 days.",
      undefined,
    );
  });

  it("marks the chip as pressed when its passage is the open one", async () => {
    chat.messages = [ANSWER];
    renderPanel(true, false, undefined, { openChunkId: SOURCE.chunkId });

    expect(
      await screen.findByRole("button", { name: /^Citation 1/ }, CHIP_TIMEOUT),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("leaves every chip unpressed when nothing is open", async () => {
    chat.messages = [ANSWER];
    renderPanel(true, false, undefined, { openChunkId: null });

    expect(
      await screen.findByRole("button", { name: /^Citation 1/ }, CHIP_TIMEOUT),
    ).toHaveAttribute("aria-pressed", "false");
  });
});

describe("ChatPanel — a conversation that is full", () => {
  const full = {
    title: "This conversation has reached its limit of 40 saved messages.",
    detail:
      "Start a new conversation to keep going — this one stays where it is.",
  };

  it("says so before the reader types, not after they send", () => {
    // The route refuses correctly, but only once the question is written, and
    // the question is then lost beside a composer still inviting another.
    render(
      <ChatPanel
        workspaceId="w1"
        hasReadyDocuments
        onOpenSource={() => undefined}
        openChunkId={null}
        messageCap={full}
      />,
    );

    expect(screen.getByText(full.title)).toBeInTheDocument();
    expect(screen.getByText(full.detail)).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: /ask a question/i }),
    ).toBeDisabled();
  });

  it("leaves the composer open while there is room", () => {
    renderPanel();

    expect(
      screen.getByRole("textbox", { name: /ask a question/i }),
    ).toBeEnabled();
  });
});
