import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  type Mock,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { ChatSource } from "@/lib/ai/types";

import { SourcePanel } from "./source-panel";
import { DOCUMENT_NOT_FOUND } from "@/lib/documents/not-found";
import { workspaceDocumentText } from "@/lib/documents/text-loader";

const CONTENT = "Before it. Expenses are reimbursed within 30 days. After it.";
const QUOTE = "Expenses are reimbursed within 30 days.";

function source(overrides: Partial<ChatSource> = {}): ChatSource {
  const charStart = CONTENT.indexOf(QUOTE);

  return {
    marker: 1,
    chunkId: "chunk-1",
    documentId: "doc-1",
    filename: "handbook.pdf",
    pageNumber: 3,
    charStart,
    charEnd: charStart + QUOTE.length,
    quote: QUOTE,
    ...overrides,
  };
}

/** The real workspace loader, so these keep covering it end to end — only the
 * network under it is stubbed. */
const loadText = workspaceDocumentText("w1");

function mockFetch(response: Partial<Response> & { json?: () => unknown }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve({
        ok: response.ok ?? true,
        status: response.status ?? 200,
        json: response.json ?? (() => Promise.resolve({})),
      } as Response),
    ),
  );
}

function loaded(contentText: string | null = CONTENT) {
  mockFetch({ json: () => Promise.resolve({ document: { contentText } }) });
}

// Held as a reference rather than asserted through the prototype: reading a
// method off a prototype to assert on it detaches it from its receiver.
let scrollIntoView: Mock<Element["scrollIntoView"]>;

beforeEach(() => {
  // jsdom has no layout, so scrollIntoView is not implemented on elements.
  scrollIntoView = vi.fn<Element["scrollIntoView"]>();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPanel(props: Partial<Parameters<typeof SourcePanel>[0]> = {}) {
  const onClose = vi.fn();

  render(
    <SourcePanel
      target={{ kind: "citation", source: source(), claim: null }}
      loadText={loadText}
      onClose={onClose}
      {...props}
    />,
  );

  return { onClose };
}

describe("SourcePanel — the citation invariant, on screen", () => {
  it("highlights exactly the passage the answer quoted", async () => {
    loaded();
    renderPanel();

    // The whole chain, visible: offsets recorded at chunking time slice the
    // stored document back into precisely the cited text.
    const mark = await screen.findByText(QUOTE);
    expect(mark.tagName).toBe("MARK");
  });

  it("shows the document around the passage, not the passage alone", async () => {
    loaded();
    renderPanel();

    await screen.findByText(QUOTE);

    // A citation you cannot read around is barely better than no citation.
    expect(screen.getByText(/Before it\./)).toBeInTheDocument();
    expect(screen.getByText(/After it\./)).toBeInTheDocument();
  });

  it("scrolls the highlight into view once the text is rendered", async () => {
    loaded();
    renderPanel();

    await screen.findByText(QUOTE);

    await waitFor(() => {
      expect(scrollIntoView).toHaveBeenCalled();
    });
  });

  it("warns when the document no longer matches the citation", async () => {
    // Re-uploaded or re-extracted: the offsets now point somewhere else.
    loaded("Completely different text that does not contain the passage.");
    renderPanel();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /document has changed/i,
    );
    // The quote captured at answer time is still shown, so the reader is not
    // left with nothing.
    expect(screen.getByText(QUOTE)).toBeInTheDocument();
  });
});

describe("SourcePanel — states", () => {
  it("says it is loading before the document arrives", () => {
    mockFetch({ json: () => new Promise(() => undefined) });
    renderPanel();

    expect(screen.getByText(/loading the source/i)).toBeInTheDocument();
  });

  it("does not show the passage of a deleted document", async () => {
    mockFetch({
      ok: false,
      status: 404,
      json: () => Promise.resolve(DOCUMENT_NOT_FOUND),
    });
    renderPanel();

    expect(await screen.findByText(/has been deleted/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        "Its text is gone, and so is the passage this answer cited.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(QUOTE)).not.toBeInTheDocument();
  });

  it("speaks of a passage only to a reader who came from a citation", async () => {
    mockFetch({
      ok: false,
      status: 404,
      json: () => Promise.resolve(DOCUMENT_NOT_FOUND),
    });
    renderPanel({
      target: {
        kind: "document",
        documentId: "doc-1",
        filename: "handbook.pdf",
      },
    });

    expect(await screen.findByText(/has been deleted/i)).toBeInTheDocument();
    expect(screen.queryByText(/passage/i)).not.toBeInTheDocument();
  });

  it.each([
    [500, /^This source couldn't be loaded\.$/],
    [404, /^This document can't be opened right now\..*sign in again\.$/],
  ])(
    "promises no passage where none was saved, after a %i",
    async (status, only) => {
      mockFetch({ ok: false, status });
      renderPanel({
        target: {
          kind: "citation",
          source: source({ quote: "" }),
          claim: null,
        },
      });

      expect(await screen.findByRole("alert")).toHaveTextContent(only);
    },
  );

  it("does not call a document deleted when the reader was refused", async () => {
    mockFetch({
      ok: false,
      status: 404,
      json: () => Promise.resolve({ error: "Workspace not found." }),
    });
    renderPanel();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This document can't be opened right now.");
    expect(alert).toHaveTextContent(
      "Reload the page. If you signed out in another tab, sign in again.",
    );
    expect(screen.getByText(QUOTE)).toBeInTheDocument();
    expect(screen.queryByText(/has been deleted/i)).not.toBeInTheDocument();
  });

  it("falls back to the stored quote when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("offline"))),
    );
    renderPanel();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't be loaded/i,
    );
    expect(screen.getByText(QUOTE)).toBeInTheDocument();
  });

  it("explains when a document has no stored text", async () => {
    loaded(null);
    renderPanel();

    expect(
      await screen.findByText(/text is no longer stored/i),
    ).toBeInTheDocument();
  });

  it("renders nothing at all when no citation is open", () => {
    renderPanel({ target: null });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("SourcePanel — the closest sentence", () => {
  const TEXT =
    "Before it. Receipts are required for every claim. Expenses are reimbursed within 30 days. After it.";
  const PASSAGE =
    "Receipts are required for every claim. Expenses are reimbursed within 30 days.";
  const LEGEND = /In bold: the sentence closest to the claim/;

  function cite(claim: string | null, contentText = TEXT) {
    loaded(contentText);
    const charStart = TEXT.indexOf(PASSAGE);
    renderPanel({
      target: {
        kind: "citation",
        source: source({
          charStart,
          charEnd: charStart + PASSAGE.length,
          quote: PASSAGE,
        }),
        claim,
      },
    });
  }
  const bold = () => document.querySelector("mark strong");

  it("sets the sentence closest to the claim in bold, under a legend", async () => {
    cite("Expenses are paid in 30 days.");

    expect(await screen.findByText(LEGEND)).toBeInTheDocument();
    expect(bold()).toHaveTextContent(
      "Closest sentence, a guess: Expenses are reimbursed within 30 days.",
    );
  });

  it("keeps the legend out of the text that scrolls to the bold", async () => {
    cite("Expenses are paid in 30 days.");
    const legend = await screen.findByText(LEGEND);

    expect(
      screen.getByRole("region", { name: /^Source text of/ }),
    ).not.toContainElement(legend);
  });

  it("scrolls to the bold sentence rather than the whole passage", async () => {
    cite("Expenses are paid in 30 days.");
    await screen.findByText(LEGEND);

    await waitFor(() => {
      expect(scrollIntoView.mock.contexts).toContain(bold());
    });
  });

  it("sets nothing in bold without a claim", async () => {
    cite(null);
    await screen.findByText(PASSAGE);

    expect(bold()).toBeNull();
    expect(screen.queryByText(LEGEND)).not.toBeInTheDocument();
  });

  it("sets nothing in bold when the claim shares no word with the passage", async () => {
    cite("Parking is free on weekends.");
    await screen.findByText(PASSAGE);

    expect(bold()).toBeNull();
    expect(screen.queryByText(LEGEND)).not.toBeInTheDocument();
  });

  it("sets nothing in bold once the document has changed", async () => {
    cite(
      "Expenses are paid in 30 days.",
      "Completely different text that does not contain the passage at all.",
    );
    await screen.findByRole("alert");

    expect(bold()).toBeNull();
    expect(screen.queryByText(LEGEND)).not.toBeInTheDocument();
  });
});

describe("SourcePanel — heading and dismissal", () => {
  it("names the document and the marker that opened it", async () => {
    loaded();
    renderPanel();

    expect(
      await screen.findByRole("heading", { name: "handbook.pdf" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/cited as \[1\].*page 3/i)).toBeInTheDocument();
  });

  it("omits the page for formats that have none", async () => {
    loaded();
    renderPanel({
      target: {
        kind: "citation",
        source: source({ pageNumber: null }),
        claim: null,
      },
    });

    expect(await screen.findByText(/cited as \[1\]$/i)).toBeInTheDocument();
  });

  it("quotes the sentence that made the citation", async () => {
    loaded();
    renderPanel({
      target: {
        kind: "citation",
        source: source(),
        claim: "Expenses are paid in 30 days.",
      },
    });

    expect(
      await screen.findByText("Expenses are paid in 30 days.", {
        selector: "blockquote",
      }),
    ).toBeInTheDocument();
  });

  it("is described by the marker, then the sentence, as they are shown", async () => {
    loaded();
    renderPanel({
      target: {
        kind: "citation",
        source: source(),
        claim: "Expenses are paid in 30 days.",
      },
    });

    expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
      "Cited as [1] · page 3 Expenses are paid in 30 days.",
    );
  });

  it("is described by the marker alone when there is no sentence", async () => {
    loaded();
    renderPanel();

    expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
      "Cited as [1] · page 3",
    );
  });

  it("is described as the full text when opened from the list", async () => {
    loaded();
    renderPanel({
      target: {
        kind: "document",
        documentId: "doc-1",
        filename: "handbook.pdf",
      },
    });

    expect(await screen.findByRole("dialog")).toHaveAccessibleDescription(
      "The full text, as it was extracted",
    );
  });

  it("quotes nothing when the sentence could not be found", async () => {
    loaded();
    renderPanel();
    await screen.findByText(QUOTE);

    expect(document.querySelector("blockquote")).toBeNull();
  });

  it("closes on Escape", async () => {
    loaded();
    const { onClose } = renderPanel();
    await screen.findByText(QUOTE);

    await userEvent.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalled();
  });

  it("closes from the close button", async () => {
    loaded();
    const { onClose } = renderPanel();

    await userEvent.click(
      await screen.findByRole("button", { name: /close/i }),
    );

    expect(onClose).toHaveBeenCalled();
  });

  it("moves focus into the panel when it opens", async () => {
    loaded();
    renderPanel();
    await screen.findByText(QUOTE);

    // Not trapped — the panel is non-modal so the conversation stays reachable
    // — but focus has to land inside, or a keyboard user would activate a chip
    // and have nothing happen where their focus is.
    await waitFor(() => {
      const dialog = screen.getByRole("dialog");
      expect(dialog.contains(document.activeElement)).toBe(true);
    });
  });

  it("leaves the conversation behind it reachable", async () => {
    loaded();
    renderPanel();
    await screen.findByText(QUOTE);

    // A modal sheet marks everything behind it aria-hidden. Checking a citation
    // means reading the claim and the passage together, so it must not.
    expect(screen.getByRole("dialog")).not.toHaveAttribute(
      "aria-modal",
      "true",
    );
  });
});
