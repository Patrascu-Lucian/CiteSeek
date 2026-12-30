import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ChatSource, ChatUIMessage, RefusalReason } from "@/lib/ai/types";
import { toUIMessages } from "@/lib/chats/to-ui-messages";
import { DEMO_EXAMPLE_QUESTIONS } from "@/lib/demo/example-questions";

import { MessageList, messageSources, messageText } from "./message-list";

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

function userMessage(text: string): ChatUIMessage {
  return { id: "m1", role: "user", parts: [{ type: "text", text }] };
}

function assistantMessage(
  text: string,
  sources: ChatSource[] | null,
): ChatUIMessage {
  return {
    id: "m2",
    role: "assistant",
    parts: [
      ...(sources
        ? ([{ type: "data-sources", id: "sources", data: sources }] as const)
        : []),
      { type: "text", text },
    ],
  };
}

describe("messageText / messageSources", () => {
  it("joins text across parts", () => {
    const message = {
      id: "m",
      role: "assistant",
      parts: [
        { type: "text", text: "Half " },
        { type: "text", text: "and half." },
      ],
    } as ChatUIMessage;

    expect(messageText(message)).toBe("Half and half.");
  });

  it("returns no sources for a message that carries none", () => {
    // A refusal. There is nothing to cite, and nothing must be invented.
    expect(messageSources(assistantMessage("No idea.", null))).toEqual([]);
  });

  it("reads the sources part when present", () => {
    expect(messageSources(assistantMessage("Yes [1].", [SOURCE]))).toEqual([
      SOURCE,
    ]);
  });
});

describe("MessageList", () => {
  it("invites a first question when the conversation is empty", () => {
    render(
      <MessageList
        messages={[]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    expect(
      screen.getByText(/ask a question about your documents/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/answers cite the passages/i)).toBeInTheDocument();
  });

  it("offers starter questions on the demo, and asks the one that is clicked", async () => {
    const onAsk = vi.fn();
    render(
      <MessageList
        messages={[]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload={false}
        signedIn={false}
        isDemo
        onAsk={onAsk}
      />,
    );

    const [first] = DEMO_EXAMPLE_QUESTIONS;
    await userEvent.click(screen.getByRole("button", { name: first }));

    expect(onAsk).toHaveBeenCalledWith(first);
  });

  it("does not claim the documents are yours on the shared demo", () => {
    // They are not — it is read-only and seeded, and this is the first sentence
    // a stranger reads.
    render(
      <MessageList
        messages={[]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload={false}
        signedIn={false}
        isDemo
        onAsk={() => undefined}
      />,
    );

    expect(screen.queryByText(/your documents/i)).not.toBeInTheDocument();
  });

  it("keeps the starter questions off a workspace someone uploaded to", () => {
    // Someone who uploaded the documents knows what is in them, and a question
    // about a handbook they have never seen would be noise.
    render(
      <MessageList
        messages={[]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    expect(
      screen.queryByRole("button", { name: DEMO_EXAMPLE_QUESTIONS[0] }),
    ).not.toBeInTheDocument();
  });

  it("shows a pending answer between the question and the first token", () => {
    // ~1.03s measured, during which the reader sees only their own message.
    render(
      <MessageList
        messages={[userMessage("What is the policy?")]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
        pending
      />,
    );

    expect(document.querySelector("[data-pending]")).toBeInTheDocument();
  });

  it("drops the pending bubble once an answer exists", () => {
    render(
      <MessageList
        messages={[userMessage("What is the policy?")]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    expect(document.querySelector("[data-pending]")).not.toBeInTheDocument();
  });

  it("announces who said what rather than relying on alignment", () => {
    // Left and right mean nothing to a screen reader.
    render(
      <MessageList
        messages={[userMessage("What is the policy?")]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    expect(screen.getByText("You asked:")).toBeInTheDocument();
  });

  it("renders an assistant answer with its citation chip", async () => {
    render(
      <MessageList
        messages={[
          userMessage("What is the policy?"),
          assistantMessage("Paid in 30 days [1].", [SOURCE]),
        ]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    // A longer wait than the 1s default, because `Answer` is now loaded through
    // `next/dynamic`. Resolving it makes Vitest transform the whole markdown
    // stack — Streamdown, its parser, highlighter and diagram renderer — on
    // first use, which takes over a second when the full suite is competing for
    // the transform pipeline. It resolves in ~500ms when this file runs alone,
    // which is exactly the kind of difference that reads as flake if the reason
    // is not written down.
    expect(
      await screen.findByRole(
        "button",
        { name: /^Citation 1/ },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
  });

  it("renders a user question as plain text, never as markdown", () => {
    // A question containing markdown must not be interpreted -- the user typed
    // characters, not formatting.
    render(
      <MessageList
        messages={[userMessage("What does **bold** mean here?")]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    expect(screen.getByText(/\*\*bold\*\*/)).toBeInTheDocument();
  });
});

describe("MessageList — a conversation restored from the database", () => {
  /**
   * The round trip conversation history made load-bearing: stored rows go
   * through `toUIMessages` and must render exactly as a streamed answer did.
   * The failure mode is quiet — the text appears, and only the chips are gone —
   * so nothing short of asserting on them catches it.
   */
  const restored = toUIMessages([
    {
      id: "stored-1",
      position: 0,
      role: "user",
      content: "When is reimbursement paid?",
      citations: [],
      refusalReason: null,
      rewrittenQuestion: null,
      createdAt: new Date("2026-07-30T10:00:00Z"),
    },
    {
      id: "stored-2",
      position: 1,
      role: "assistant",
      content: "Within 30 days of an approved claim [1].",
      citations: [
        {
          chunkId: "chunk-restored",
          documentId: "doc-1",
          filename: "handbook.pdf",
          pageNumber: 7,
          charStart: 0,
          charEnd: 38,
          quote: "Reimbursement is paid within 30 days.",
        },
      ],
      refusalReason: null,
      rewrittenQuestion: null,
      createdAt: new Date("2026-07-30T10:00:01Z"),
    },
  ]);

  it("renders a stored answer with a working citation chip", async () => {
    const onSelectSource = vi.fn();
    render(
      <MessageList
        messages={restored}
        onSelectSource={onSelectSource}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    const chip = await screen.findByRole(
      "button",
      { name: /^Citation 1/ },
      { timeout: 5_000 },
    );
    await userEvent.click(chip);

    // Clicking it hands back the passage, so the source panel can open at it —
    // which is what makes a reloaded citation as good as a live one.
    expect(onSelectSource).toHaveBeenCalledWith(
      expect.objectContaining({ chunkId: "chunk-restored", pageNumber: 7 }),
      "Within 30 days of an approved claim.",
      "stored-1",
    );
  });

  it("keeps the question as text, with no chip of its own", async () => {
    render(
      <MessageList
        messages={restored}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    expect(screen.getByText(/when is reimbursement paid/i)).toBeInTheDocument();
    await screen.findByRole(
      "button",
      { name: /^Citation 1/ },
      { timeout: 5_000 },
    );
    expect(screen.getAllByRole("button", { name: /^Citation/ })).toHaveLength(
      1,
    );
  });
});

describe("MessageList — a refusal", () => {
  function refusalMessage(): ChatUIMessage {
    return {
      id: "m3",
      role: "assistant",
      parts: [
        {
          type: "data-refusal",
          id: "refusal",
          data: { reason: "no_relevant_passages" },
        },
        { type: "text", text: "I couldn't find anything relevant." },
      ],
    };
  }

  it("renders the refusal panel beside the text, not instead of it", async () => {
    render(
      <MessageList
        messages={[refusalMessage()]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    // The sentence is still the answer to the question that was asked.
    expect(
      await screen.findByText(/couldn't find anything relevant/i, undefined, {
        timeout: 5_000,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("handbook.pdf")).toBeInTheDocument();
  });

  it("cites nothing, which is the failure this whole design prevents", async () => {
    // A refusal that renders a chip would be claiming a source for a claim it
    // did not make. The route never sends both parts; this asserts the client
    // could not draw one anyway.
    render(
      <MessageList
        messages={[refusalMessage()]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    await screen.findByText(/couldn't find anything relevant/i, undefined, {
      timeout: 5_000,
    });

    expect(screen.queryByRole("button", { name: /^Citation/ })).toBeNull();
  });

  it("draws no panel for an ordinary grounded answer", () => {
    render(
      <MessageList
        messages={[assistantMessage("Paid in 30 days [1].", [SOURCE])]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );

    expect(document.querySelector("[data-refusal]")).toBeNull();
  });
});

describe("MessageList — a question the server has not written down yet", () => {
  /* Between submit and the first token nothing is streaming, so a guard on
     `streaming` alone let Edit and Delete render on a turn with no row behind
     it. Acting on either reported "That exchange is still here" about a question
     that plainly was. */
  it("offers no turn controls while the answer is still pending", () => {
    render(
      <MessageList
        messages={[userMessage("What is the policy?")]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
        onDeleteTurn={vi.fn()}
        onEditQuestion={vi.fn()}
        pending
      />,
    );

    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
  });
});

describe("MessageList — editing while an answer is on its way", () => {
  const asked = [
    userMessage("When am I paid?"),
    assistantMessage("Within 30 days.", null),
    { ...userMessage("And equipment?"), id: "m3" },
  ];

  const list = (props: Partial<React.ComponentProps<typeof MessageList>>) => (
    <MessageList
      messages={asked}
      onSelectSource={vi.fn()}
      selectedChunkId={null}
      uploadHref={null}
      documents={[]}
      canUpload={false}
      signedIn
      isDemo={false}
      onAsk={vi.fn()}
      onDeleteTurn={vi.fn()}
      onEditQuestion={vi.fn()}
      {...props}
    />
  );

  it.each([
    ["before its first word", { pending: true }],
    [
      "while it is written",
      {
        messages: [...asked, { ...assistantMessage("Also", null), id: "m4" }],
        streaming: true,
      },
    ],
  ])("lets an earlier exchange be deleted but not edited, %s", (_, state) => {
    render(list(state));

    expect(
      screen.getByRole("button", { name: /^Delete .*“When am I paid/ }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: /^Edit .*“When am I paid/ }),
    ).toBeDisabled();
  });

  it("holds an edit that was already open, and sends it once the answer is in", async () => {
    const edit = { editingId: "m1", onEditQuestion: vi.fn() };
    const { rerender } = render(list({ ...edit, pending: true }));
    const field = screen.getByRole("textbox", { name: "Edit your question" });

    await userEvent.type(field, " Exactly?{Enter}");
    rerender(list({ ...edit, streaming: true }));
    await userEvent.type(field, "{Enter}");
    expect(edit.onEditQuestion).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Ask again" })).toBeDisabled();

    rerender(list(edit));
    await userEvent.type(field, "{Enter}");
    expect(edit.onEditQuestion).toHaveBeenCalledExactlyOnceWith(
      "m1",
      "When am I paid? Exactly?",
    );
  });
});

describe("MessageList — naming a turn's controls", () => {
  it("names Edit with the same shortened question as Delete", () => {
    const question = `${"How much annual leave do employees receive ".repeat(2)}\nin their first year?`;

    render(
      <MessageList
        messages={[
          userMessage(question),
          assistantMessage("Twenty days [1].", [SOURCE]),
        ]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
        onDeleteTurn={vi.fn()}
        onEditQuestion={vi.fn()}
      />,
    );

    const edit = screen.getByRole("button", { name: /^edit the question/i });
    const shortened = edit.getAttribute("aria-label")!.match(/“(.*)”/)![1]!;

    expect(shortened).not.toContain("\n");
    expect(shortened.endsWith("…")).toBe(true);
    expect(
      screen.getByRole("button", {
        name: `Delete the exchange starting “${shortened}”`,
      }),
    ).toBeInTheDocument();
  });
});

describe("MessageList — copying an answer", () => {
  const props = {
    onSelectSource: vi.fn(),
    selectedChunkId: null,
    uploadHref: "/w/w1",
    documents: ["handbook.pdf"],
    canUpload: true,
    signedIn: true,
    isDemo: false,
    onAsk: () => undefined,
  };

  it("offers the control on the answer, not on the question", () => {
    render(
      <MessageList
        {...props}
        messages={[
          userMessage("What is the policy?"),
          assistantMessage("Paid in 30 days [1].", [SOURCE]),
        ]}
      />,
    );

    expect(
      screen.getAllByRole("button", { name: /copy the answer/i }),
    ).toHaveLength(1);
  });

  it("names each copy control for the question it answers", () => {
    // Identical names give a screen reader's control list several "Copy the
    // answer" entries, and voice control no unique target.
    render(
      <MessageList
        {...props}
        messages={[
          userMessage("What is the policy?"),
          assistantMessage("Paid in 30 days [1].", [SOURCE]),
          { ...userMessage("And the deposit?"), id: "m3" },
          {
            ...assistantMessage("Protected in 30 days [1].", [SOURCE]),
            id: "m4",
          },
        ]}
      />,
    );

    const names = screen
      .getAllByRole("button", { name: /copy the answer/i })
      .map((button) => button.getAttribute("aria-label"));

    expect(names).toEqual([
      "Copy the answer to “What is the policy?”",
      "Copy the answer to “And the deposit?”",
    ]);
  });

  it("waits until the answer has finished arriving", () => {
    // Half an answer is not what a reader means to take away, and its markers
    // are not all resolved yet.
    render(
      <MessageList
        {...props}
        streaming
        messages={[
          userMessage("What is the policy?"),
          assistantMessage("Paid in 3", [SOURCE]),
        ]}
      />,
    );

    expect(
      screen.queryByRole("button", { name: /copy the answer/i }),
    ).not.toBeInTheDocument();
  });
});

describe("the answer when the stream ends", () => {
  const list = (streaming: boolean) => (
    <MessageList
      messages={[
        userMessage("What is the policy?"),
        assistantMessage("Paid in 30 days [1].", [SOURCE]),
      ]}
      onSelectSource={vi.fn()}
      selectedChunkId={null}
      uploadHref="/w/w1"
      documents={["handbook.pdf"]}
      canUpload
      signedIn
      isDemo={false}
      onAsk={() => undefined}
      onDeleteTurn={() => undefined}
      streaming={streaming}
    />
  );

  it("keeps the question's element too, when its controls arrive", () => {
    // `deletable` turns true at the same moment, and gating the wrapper on it
    // re-parented the question. Nothing in it is focusable, so a selection in a
    // question was the visible cost.
    const { container, rerender } = render(list(true));
    const streamingQuestion = container.querySelector(
      "[data-message-bubble='user']",
    );
    expect(streamingQuestion).not.toBeNull();

    rerender(list(false));

    expect(container.querySelector("[data-message-bubble='user']")).toBe(
      streamingQuestion,
    );
  });

  it("renders no controls slot before there is a control in it", () => {
    // The row's `gap-1` would otherwise put 4px beside the bubble for an empty
    // div, which is what made an unconditional wrapper a layout change.
    const { container } = render(list(true));

    expect(container.querySelectorAll("[data-turn-actions]")).toHaveLength(0);
  });

  it("keeps the same element, rather than rebuilding it around the copy control", () => {
    /* `copyable` turns true at that moment, and a new parent makes React rebuild
       the answer, parsing the prose again. Node identity is the only way to see
       it: the rendered output is the same either way. */
    const { container, rerender } = render(list(true));
    const streamingBubble = container.querySelector(
      "[data-message-bubble='assistant']",
    );
    expect(streamingBubble).not.toBeNull();

    rerender(list(false));

    expect(container.querySelector("[data-message-bubble='assistant']")).toBe(
      streamingBubble,
    );
  });
});

describe("MessageList — refusals earlier in a conversation", () => {
  const asked = (id: string, text: string): ChatUIMessage => ({
    ...userMessage(text),
    id,
  });

  const refused = (
    id: string,
    reason: RefusalReason = "no_relevant_passages",
  ): ChatUIMessage => ({
    id,
    role: "assistant",
    parts: [
      { type: "data-refusal", id: `refusal-${id}`, data: { reason } },
      { type: "text", text: "The documents do not cover that." },
    ],
  });

  const threeRefusals = () => [
    asked("q1", "Is there a gym?"),
    refused("a1"),
    asked("q2", "Is there parking?"),
    refused("a2"),
    asked("q3", "Is there a canteen?"),
    refused("a3"),
  ];

  function renderTurns(messages: ChatUIMessage[]) {
    render(
      <MessageList
        messages={messages}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
        uploadHref="/w/w1"
        documents={["handbook.pdf"]}
        canUpload
        signedIn
        isDemo={false}
        onAsk={() => undefined}
      />,
    );
  }

  it("draws the full panel on the latest refusal only", () => {
    renderTurns(threeRefusals());

    const panels = document.querySelectorAll("[data-refusal]");
    expect(panels).toHaveLength(1);
    expect(document.querySelector("ol")!.lastElementChild).toContainElement(
      panels[0] as HTMLElement,
    );
    expect(document.querySelectorAll("[data-past-refusal]")).toHaveLength(2);
  });

  it("compacts a refusal once an answer follows it", () => {
    renderTurns([
      asked("q1", "Is there a gym?"),
      refused("a1"),
      asked("q2", "When is reimbursement paid?"),
      { ...assistantMessage("Paid in 30 days [1].", [SOURCE]), id: "a2" },
    ]);

    expect(document.querySelector("[data-refusal]")).toBeNull();
    expect(document.querySelectorAll("[data-past-refusal]")).toHaveLength(1);
  });

  it("names each earlier refusal's disclosure after its question", () => {
    renderTurns(threeRefusals());

    expect(
      [...document.querySelectorAll("[data-past-refusal] summary")].map(
        (summary) => summary.textContent,
      ),
    ).toEqual([
      "Why the documents could not answer “Is there a gym?”",
      "Why the documents could not answer “Is there parking?”",
    ]);
  });

  it.each([
    ["no_relevant_passages", "No passage was close enough to answer from."],
    ["no_documents", "Nothing had finished processing when this was asked."],
    [
      "embedding_model_mismatch",
      "The documents could not be searched when this was asked.",
    ],
  ] as const)(
    "says what was true when %s was given, naming no document",
    (reason, line) => {
      renderTurns([
        asked("q1", "Is there a gym?"),
        refused("a1", reason),
        asked("q2", "Is there parking?"),
      ]);

      const past = document.querySelector("[data-past-refusal]");
      expect(past).toHaveTextContent(line);
      expect(past).not.toHaveTextContent("handbook.pdf");
    },
  );
});
