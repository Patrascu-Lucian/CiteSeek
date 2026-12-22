import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, FileWarning, Loader2 } from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { ChatSource } from "@/lib/ai/types";
import {
  closestSentence,
  highlightForCitation,
  unwrapForDisplay,
} from "@/lib/rag/highlight";

/**
 * A document, opened either at a cited passage or from the top. The whole text
 * either way: the paragraph around a citation is what tells you whether the
 * answer used it fairly, and a reader browsing the list wants the rest anyway.
 */

export type SourceTarget =
  | { kind: "citation"; source: ChatSource; claim: string | null }
  | { kind: "document"; documentId: string; filename: string };

export const documentIdOf = (target: SourceTarget): string =>
  target.kind === "citation" ? target.source.documentId : target.documentId;

/** How the panel gets a document's canonical text. Injected rather than fetched
 * here, because local mode has no route to call — its text is in IndexedDB, and
 * the panel is the same component either way. */
export type LoadDocumentText = (documentId: string) => Promise<LoadState>;

export type LoadState =
  | { status: "loading" }
  | { status: "loaded"; contentText: string }
  /** The document is gone, its text was never stored, or the reader was refused. */
  | { status: "unavailable"; reason: "deleted" | "no-text" | "denied" }
  | { status: "error" };

const UNAVAILABLE_COPY = {
  deleted: "This document has been deleted.",
  "no-text": "This document's text is no longer stored.",
  denied: "This document can't be opened right now.",
};

export function SourcePanel({
  target,
  loadText,
  deleted = false,
  onClose,
}: {
  target: SourceTarget | null;
  loadText: LoadDocumentText;
  /** Its text may already be on screen, and asking again only returns the 404. */
  deleted?: boolean;
  onClose: () => void;
}) {
  const id = useId();
  if (!target) return null;

  const filename =
    target.kind === "citation" ? target.source.filename : target.filename;
  const claim = target.kind === "citation" ? target.claim : null;

  return (
    /*
      Non-modal: checking a citation means reading the claim and the passage
      together, and a modal sheet dims the conversation behind it. What that
      gives up is the focus trap, which was never wanted — Radix still moves
      focus in, restores it, and dismisses on Escape. Outside clicks deliberately
      do not dismiss, or the panel would vanish on the way back to the answer.
    */
    <Sheet open modal={false} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        overlay={false}
        aria-describedby={claim ? `${id}-line ${id}-claim` : `${id}-line`}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <SheetHeader>
          <SheetTitle>{filename}</SheetTitle>
          {/* Not SheetDescription: Radix lists its id after aria-describedby's,
            which would announce the claim before this line. */}
          <p id={`${id}-line`} className="text-muted-foreground text-sm">
            {target.kind === "document"
              ? "The full text, as it was extracted"
              : target.source.pageNumber === null
                ? `Cited as [${target.source.marker}]`
                : `Cited as [${target.source.marker}] · page ${target.source.pageNumber}`}
          </p>
          {claim ? (
            <blockquote
              id={`${id}-claim`}
              className="border-border text-foreground border-l-2 pl-3 text-sm"
            >
              {claim}
            </blockquote>
          ) : null}
        </SheetHeader>

        {/* Keyed by document so a citation from another source remounts clean,
          rather than resetting state inside the fetch effect and rendering one
          frame of the previous document's text. */}
        <SourceBody
          key={documentIdOf(target)}
          target={target}
          loadText={loadText}
          deleted={deleted}
        />
      </SheetContent>
    </Sheet>
  );
}

function SourceBody({
  target,
  loadText,
  deleted,
}: {
  target: SourceTarget;
  loadText: LoadDocumentText;
  deleted: boolean;
}) {
  const [loaded, setLoaded] = useState<LoadState>({ status: "loading" });
  const state: LoadState = deleted
    ? { status: "unavailable", reason: "deleted" }
    : loaded;
  const markRef = useRef<HTMLElement>(null);
  const boldRef = useRef<HTMLElement>(null);

  const source = target.kind === "citation" ? target.source : null;
  const claim = target.kind === "citation" ? target.claim : null;
  const documentId = documentIdOf(target);

  useEffect(() => {
    // Guards a slow response for a citation the reader has already replaced
    // from overwriting the newer one.
    let current = true;

    void (async () => {
      try {
        const next = await loadText(documentId);

        if (current) setLoaded(next);
      } catch {
        if (current) setLoaded({ status: "error" });
      }
    })();

    return () => {
      current = false;
    };
  }, [documentId, loadText]);

  // Scrolls once the highlight exists, not when the panel opens: the text has to
  // be in the DOM before there is anything to scroll to.
  useEffect(() => {
    if (state.status !== "loaded") return;

    (boldRef.current ?? markRef.current)?.scrollIntoView({ block: "center" });
  }, [state.status, source?.chunkId, claim]);

  const highlight =
    state.status === "loaded" && source
      ? highlightForCitation(state.contentText, source)
      : null;
  // Only on the passage as cited: on a changed document it would be a guess
  // about text the answer never saw.
  const bold =
    highlight?.matchesQuote && claim
      ? closestSentence(highlight.cited, claim)
      : null;

  const plain =
    state.status === "loaded" && !source
      ? unwrapForDisplay(state.contentText)
      : null;

  return (
    <>
      {/* Outside the region: centering the bold scrolled it out of view. */}
      {bold ? (
        <p className="text-muted-foreground border-b px-6 py-2 text-xs">
          In bold: the sentence closest to the claim, by shared words. A guess,
          not part of the citation.
        </p>
      ) : null}
      {/*
        Scrolls, and holds no focusable children — so without a tab stop of its own
        a keyboard-only reader cannot reach the rest of the document. Caught by axe
        as `scrollable-region-focusable`. Named `role="region"` rather than a bare
        `tabIndex`, which would be a stop that announces nothing.
      */}
      <div
        role="region"
        aria-label={`Source text of ${target.kind === "citation" ? target.source.filename : target.filename}`}
        tabIndex={0}
        className="focus-visible:ring-ring flex-1 overflow-y-auto px-6 py-4 focus-visible:ring-2 focus-visible:outline-none"
      >
        {state.status === "loading" ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Loading the source…
          </p>
        ) : null}

        {state.status === "error" ? (
          <div role="alert" className="text-sm">
            <p className="font-medium">This source couldn&apos;t be loaded.</p>
            {source?.quote ? (
              <>
                <p className="text-muted-foreground mt-1">
                  The passage the answer quoted is below, so you can still read
                  it.
                </p>
                <StoredQuote quote={source.quote} />
              </>
            ) : null}
          </div>
        ) : null}

        {state.status === "unavailable" ? (
          <div
            role={state.reason === "denied" ? "alert" : undefined}
            className="text-sm"
          >
            <p className="flex items-center gap-2 font-medium">
              <FileWarning aria-hidden="true" className="size-4" />
              {UNAVAILABLE_COPY[state.reason]}
            </p>
            {state.reason === "denied" ? (
              <p className="text-muted-foreground mt-1">
                Reload the page. If you signed out in another tab, sign in
                again.
              </p>
            ) : null}
            {source && state.reason === "deleted" ? (
              <p className="text-muted-foreground mt-1">
                Its text is gone, and so is the passage this answer cited.
              </p>
            ) : source?.quote ? (
              <>
                <p className="text-muted-foreground mt-1">
                  The passage the answer quoted was saved with the citation:
                </p>
                <StoredQuote quote={source.quote} />
              </>
            ) : null}
          </div>
        ) : null}

        {highlight ? (
          <>
            {!highlight.matchesQuote ? (
              <div
                role="alert"
                className="border-border bg-muted/50 mb-4 flex gap-2 rounded-md border p-3 text-sm"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0"
                />
                <div>
                  <p className="font-medium">
                    This document has changed since the answer was written.
                  </p>
                  <p className="text-muted-foreground mt-1">
                    The highlight below may not be the passage that was cited.
                    What the answer quoted was:
                  </p>
                  {source ? <StoredQuote quote={source.quote} /> : null}
                </div>
              </div>
            ) : null}

            {/* Not virtualized: a document is a few hundred kilobytes at most, and
              windowing would break both the scroll target and find-in-page. */}
            <p className="text-sm leading-relaxed whitespace-pre-wrap">
              {highlight.before}
              {/* Underlined as well as tinted: the tint alone carried the whole
                claim in color, which is the one thing a highlight must not do. */}
              <mark
                ref={markRef}
                className="bg-primary/30 text-foreground decoration-primary rounded-sm box-decoration-clone px-0.5 underline decoration-2 underline-offset-4"
              >
                {bold ? (
                  <>
                    {highlight.cited.slice(0, bold.start)}
                    <strong ref={boldRef} className="font-semibold">
                      <span className="sr-only">
                        Closest sentence, a guess:{" "}
                      </span>
                      {highlight.cited.slice(bold.start, bold.end)}
                    </strong>
                    {highlight.cited.slice(bold.end)}
                  </>
                ) : (
                  highlight.cited
                )}
              </mark>
              {highlight.after}
            </p>
          </>
        ) : null}

        {plain ? (
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{plain}</p>
        ) : null}
      </div>
    </>
  );
}

function StoredQuote({ quote }: { quote: string }) {
  return (
    <blockquote className="border-border text-muted-foreground mt-2 border-l-2 pl-3 text-sm">
      {quote}
    </blockquote>
  );
}
