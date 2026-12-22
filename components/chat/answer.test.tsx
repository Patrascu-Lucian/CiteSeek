import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ChatSource } from "@/lib/ai/types";

import { Answer } from "./answer";

function source(overrides: Partial<ChatSource> = {}): ChatSource {
  return {
    marker: 1,
    chunkId: "chunk-1",
    documentId: "doc-1",
    filename: "handbook.pdf",
    pageNumber: 3,
    charStart: 0,
    charEnd: 10,
    quote: "Expenses are reimbursed within 30 days.",
    ...overrides,
  };
}

function renderAnswer(props: Partial<Parameters<typeof Answer>[0]> = {}) {
  const onSelectSource = vi.fn();

  render(
    <Answer
      text="Expenses are paid in 30 days [1]."
      sources={[source()]}
      questionId="question-1"
      onSelectSource={onSelectSource}
      selectedChunkId={null}
      {...props}
    />,
  );

  return { onSelectSource };
}

describe("Answer — citation markers", () => {
  it("renders a marker as a button naming its document", async () => {
    renderAnswer();

    // The accessible name, not the visible "1": a screen reader user needs to
    // know what opening it will show.
    expect(
      await screen.findByRole("button", {
        name: "Citation 1: handbook.pdf, page 3",
      }),
    ).toBeInTheDocument();
  });

  it("hands the whole source back when a chip is activated", async () => {
    const { onSelectSource } = renderAnswer();

    await userEvent.click(
      await screen.findByRole("button", { name: /^Citation 1/ }),
    );

    // The chip passes the server's record, not a number the client re-resolved.
    expect(onSelectSource).toHaveBeenCalledWith(
      expect.objectContaining({ chunkId: "chunk-1", marker: 1 }),
      "Expenses are paid in 30 days.",
      "question-1",
    );
  });

  it("hands back the sentence its own chip stands in", async () => {
    const { onSelectSource } = renderAnswer({
      text: "Expenses are paid in 30 days [1]. Travel is booked ahead [2].",
      sources: [source(), source({ marker: 2, chunkId: "chunk-2" })],
    });

    await userEvent.click(
      await screen.findByRole("button", { name: /^Citation 2/ }),
    );

    expect(onSelectSource).toHaveBeenCalledWith(
      expect.objectContaining({ marker: 2 }),
      "Travel is booked ahead.",
      "question-1",
    );
  });

  it("renders an invented marker as plain text, not a chip", async () => {
    // Only one passage was retrieved, and the model wrote [7]. There is nothing
    // to open, so nothing may look openable.
    renderAnswer({ text: "A claim [7] with no passage behind it." });

    // `findByText` on the marker alone now matches the note below the answer as
    // well, so this asks the question it always meant: the sentence keeps its
    // number, and nothing in the answer is pressable.
    expect(
      await screen.findByText(/A claim \[7\] with no passage behind it\./),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("marks the open citation as pressed", async () => {
    renderAnswer({ selectedChunkId: "chunk-1" });

    expect(
      await screen.findByRole("button", { name: /^Citation 1/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("is reachable by keyboard", async () => {
    const { onSelectSource } = renderAnswer();
    await screen.findByRole("button", { name: /^Citation 1/ });

    await userEvent.tab();
    await userEvent.keyboard("{Enter}");

    expect(onSelectSource).toHaveBeenCalled();
  });

  it("renders a refusal with no chips at all", async () => {
    renderAnswer({
      text: "I couldn't find anything relevant to that in your documents.",
      sources: [],
    });

    expect(
      await screen.findByText(/couldn't find anything relevant/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("Answer — grouped markers", () => {
  it("renders a chip per source when the model writes [1, 2]", async () => {
    const onSelectSource = vi.fn();

    render(
      <Answer
        text="Both agree [1, 2]."
        sources={[
          source({ marker: 1 }),
          source({ marker: 2, chunkId: "chunk-2", filename: "policies.pdf" }),
        ]}
        onSelectSource={onSelectSource}
        selectedChunkId={null}
      />,
    );

    expect(
      await screen.findByRole("button", { name: /^Citation 1:/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Citation 2: policies\.pdf/ }),
    ).toBeInTheDocument();
  });

  it("leaves a group containing an invented marker as plain text", async () => {
    render(
      <Answer
        text="Both agree [1, 7]."
        sources={[source({ marker: 1 })]}
        onSelectSource={vi.fn()}
        selectedChunkId={null}
      />,
    );

    expect(await screen.findByText(/\[1, 7\]/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("Answer — a marker the model invented", () => {
  it("says why the number is not a link, rather than leaving it dead", () => {
    // The guard already refuses to link it. This is the half that was missing:
    // an inert number reads as a broken button, and the person who reported it
    // that way had written the rule. ADR 036.
    renderAnswer({ text: "A claim [7] with nothing behind it." });

    expect(
      screen.getByText(/is not one of the passages found/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/treat that claim as unsupported/i)).toBeVisible();
    // The number itself, so the reader can match the note to the sentence.
    expect(screen.getByText("[7]")).toBeInTheDocument();
  });

  it("names every invented number when there are several", () => {
    renderAnswer({ text: "Claims [7] and [9]." });

    expect(screen.getByText("[7], [9]")).toBeInTheDocument();
    expect(
      screen.getByText(/are not among the passages found/i),
    ).toBeInTheDocument();
  });

  it("stays quiet when the answer cites honestly", () => {
    // The note is for a caught fabrication. On a well-cited answer it would be
    // noise in front of every reader.
    renderAnswer();

    expect(screen.queryByText(/not one of the passages/i)).toBeNull();
  });
});

describe("Answer — a reply that declines", () => {
  const two = [source(), source({ marker: 2, chunkId: "chunk-2" })];

  it("links none of its markers and says why, once", () => {
    // Both markers resolve; the reply's form is what unlinks them (ADR 058).
    renderAnswer({
      text: "The documents do not cover the warranty; they mention the guard [1][2].",
      sources: two,
    });

    expect(screen.queryAllByRole("button", { name: /citation/i })).toEqual([]);
    expect(
      screen.getByText(/opens by declining, so its markers are not links/i),
    ).toBeVisible();
    expect(screen.queryByText(/not one of the passages/i)).toBeNull();
    expect(screen.queryByText(/nothing here is cited/i)).toBeNull();
  });

  it("keeps the uncited-refusal note when it carries no markers", () => {
    // Nothing was unlinked, so the existing note is the right one.
    renderAnswer({ text: "The documents do not cover parking.", sources: two });

    expect(screen.getByText(/nothing here is cited/i)).toBeVisible();
    expect(screen.queryByText(/opens by declining/i)).toBeNull();
  });
});

describe("Answer — an answer that cites nothing", () => {
  it("says so when passages were found and none were cited", () => {
    // "You can upload up to 2 files" — false, specific, and carrying no marker,
    // which left the reader no signal at all. ADR 037.
    renderAnswer({ text: "You can upload up to 2 files." });

    expect(screen.getByText(/nothing here is cited/i)).toBeInTheDocument();
  });

  it("names both readings rather than calling the answer wrong", () => {
    // An uncited refusal is correct under rule 4; an uncited claim is invented.
    // Nothing here can tell which, so the note states the fact and says so.
    renderAnswer({ text: "The documents do not cover that." });

    expect(
      screen.getByText(/a refusal is expected to cite nothing/i),
    ).toBeVisible();
  });

  it("stays quiet once the answer cites a passage", () => {
    renderAnswer();

    expect(screen.queryByText(/nothing here is cited/i)).toBeNull();
  });

  it("stays quiet while the answer is still streaming", () => {
    // Every answer cites nothing before its first marker arrives, so without
    // this the note flashes on all of them.
    renderAnswer({ text: "Expenses are paid", settled: false });

    expect(screen.queryByText(/nothing here is cited/i)).toBeNull();
  });

  it("stays quiet when retrieval found nothing to cite", () => {
    // The refusal the route writes: no passages, so citing none is the only
    // possible outcome and there is nothing to report.
    renderAnswer({ text: "I couldn't find anything relevant.", sources: [] });

    expect(screen.queryByText(/nothing here is cited/i)).toBeNull();
  });

  it("does not stack a second warning on an invented marker", () => {
    // `[7]` already gets the note above; adding "nothing here is cited" beneath
    // it states the same fact twice, which is how both stop being read.
    renderAnswer({ text: "A claim [7]." });

    expect(screen.getByText(/is not one of the passages found/i)).toBeVisible();
    expect(screen.queryByText(/nothing here is cited/i)).toBeNull();
  });
});

describe("Answer — a chip standing where a number could", () => {
  it("is a control rather than part of the sentence", () => {
    /*
      Measured: the local model answered "Employees receive [1] days of annual
      leave" about a document saying 28, so the chip lands exactly where the
      quantity belongs. Every guard passed — the marker resolves, so nothing
      flags it — which leaves the pill's own styling doing the work. ADR 038
      records that brackets were tried here and reverted, and what that costs.
    */
    renderAnswer({ text: "Employees receive [1] days of annual leave." });

    const chip = screen.getByRole("button", { name: /^Citation 1/ });

    expect(chip).toHaveTextContent("1");
    // The paragraph keeps the surrounding words only: the marker left the prose
    // and became a control, rather than being rendered as literal text in it.
    expect(chip.closest("p")).toHaveTextContent(
      "Employees receive 1 days of annual leave.",
    );
  });
});

describe("Answer — a selection made while it streams", () => {
  const streaming = {
    sources: [source()],
    onSelectSource: vi.fn(),
    selectedChunkId: null,
    settled: false,
  };

  /** By character offsets across the answer's text nodes, so a selection can
   * start in one node and end in another. */
  function select(from: number, to: number) {
    const prose = document.querySelector("[data-answer-prose]")!;
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let passed = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const length = node.textContent!.length;
      if (from >= passed && from <= passed + length)
        range.setStart(node, from - passed);
      if (to >= passed && to <= passed + length)
        range.setEnd(node, to - passed);
      passed += length;
    }
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    return getSelection()!.toString();
  }

  // `selectionchange` is queued as a task, as in a browser.
  const nextTask = () => new Promise((resolve) => setTimeout(resolve));

  it("keeps it when the next tokens arrive", async () => {
    const { rerender } = render(
      <Answer {...streaming} text="According to the handbook" />,
    );
    select(0, 8);
    await nextTask();

    rerender(
      <Answer {...streaming} text="According to the handbook, expenses" />,
    );

    expect(getSelection()!.toString()).toBe("Accordin");
  });

  it("does not bring back one the reader cleared", async () => {
    const { rerender } = render(
      <Answer {...streaming} text="According to the handbook" />,
    );
    select(0, 8);
    await nextTask();
    getSelection()!.removeAllRanges();
    await nextTask();

    rerender(
      <Answer {...streaming} text="According to the handbook, expenses" />,
    );

    expect(getSelection()!.toString()).toBe("");
  });

  // A token rewrites only the last text node, which shortens a selection
  // reaching into it rather than collapsing it.
  it("keeps one that starts in bold and ends in the text still growing", async () => {
    const { rerender } = render(
      <Answer {...streaming} text="**According** to the handbook" />,
    );
    const selected = select(2, 16);
    await nextTask();

    rerender(
      <Answer {...streaming} text="**According** to the handbook, expenses" />,
    );

    expect(selected).toBe("cording to the");
    expect(getSelection()!.toString()).toBe(selected);
  });

  it("keeps one that starts in an earlier paragraph", async () => {
    const { rerender } = render(
      <Answer {...streaming} text={"First paragraph.\n\nSecond one"} />,
    );
    const selected = select(6, 22);
    await nextTask();

    rerender(
      <Answer {...streaming} text={"First paragraph.\n\nSecond one grows"} />,
    );

    expect(selected).toContain("Second");
    expect(getSelection()!.toString()).toBe(selected);
  });
});
