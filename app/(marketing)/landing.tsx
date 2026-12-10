import { getImageProps, type StaticImageData } from "next/image";
import Link from "next/link";
import { FileText, MessageSquareQuote, ShieldCheck } from "lucide-react";

import desktopLight from "@/docs/images/landing-desktop.png";
import desktopDark from "@/docs/images/landing-desktop-dark.png";
import phoneLight from "@/docs/images/landing-phone.png";
import phoneDark from "@/docs/images/landing-phone-dark.png";

import { HeroGraphic } from "@/components/marketing/hero-graphic";
import { Button } from "@/components/ui/button";
import { prefetchFor, REPOSITORY_URL } from "@/lib/links";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import type { LandingCallsToAction } from "./calls-to-action";
import { pageShell } from "@/components/ui/page-shell";

/** Split from `page.tsx`, which resolves the actor: that makes it async and
 * pulls in Auth.js, neither of which React Testing Library can render. */

/* Written down because under Vitest the loader returns a URL string, not the
   object next/image reads dimensions from. CSS pixels: `pnpm demo:shots` clips
   the panel at these and writes them at 2×. */
const DESKTOP_FRAME = {
  width: 576,
  height: 432,
  // Measured at 35.1rem from lg: three fifths of the shell after its gutters
  // and the column gap. Below lg the frame stops at its own width.
  sizes: "(min-width: 1024px) 35rem, 36rem",
} as const;

const PHONE_FRAME = { width: 390, height: 488, sizes: "100vw" } as const;

const FRAME_ALT =
  "The source panel for citation 1: the sentence from the answer it supports, then the passage it cites, highlighted, with its page number and the closest sentence in bold, labeled a guess";

function Frame({
  desktop,
  phone,
  className,
}: {
  desktop: StaticImageData;
  phone: StaticImageData;
  className: string;
}) {
  const { srcSet } = getImageProps({
    src: desktop,
    alt: FRAME_ALT,
    ...DESKTOP_FRAME,
  }).props;
  const { props } = getImageProps({
    src: phone,
    alt: FRAME_ALT,
    ...PHONE_FRAME,
  });

  return (
    <picture className={className}>
      {/* A source's own width and height, so each frame reserves its own ratio. */}
      <source
        media="(min-width: 640px)"
        srcSet={srcSet}
        sizes={DESKTOP_FRAME.sizes}
        width={DESKTOP_FRAME.width}
        height={DESKTOP_FRAME.height}
      />
      <img
        {...props}
        alt={FRAME_ALT}
        className="border-border/60 rounded-lg border"
      />
    </picture>
  );
}

/* Each figure is checked against a committed report by `landing.test.tsx`.
   Recall is at three passages, not the eight where it reads 1.00: precision
   there is 0.14. No reader counts, no zero for invented citations. */
const PROOF = [
  { value: "529 ms", label: "to the first source, deployed" },
  { value: "1.09 s", label: "to the first token of prose" },
  { value: "0.95", label: "of answers found in the top three passages" },
  // Not "the pure core", which the README defines as including `lib/local`:
  // the mutation run covers retrieval and answering only.
  {
    value: "92.37%",
    label: "of 1433 mutants caught in retrieval and answering",
  },
] as const;

const steps = [
  {
    title: "The question is matched against your documents",
    body: "It is embedded and compared with the passages of the files in this workspace — scoped in the SQL of the search itself, not filtered afterward.",
  },
  {
    title: "The passages are sent before the model writes",
    body: "Whatever clears the relevance floor goes to your browser first. The model then writes with numbered markers against that payload, so a marker points at a passage that already arrived.",
  },
  {
    title: "A marker opens the passage it came from",
    body: "Clicking one opens the document at the exact characters the answer was grounded in, highlighted, with its page number — the offsets are recorded when the file is chunked.",
  },
] as const;

const features = [
  {
    icon: FileText,
    title: "Bring your own documents",
    description:
      "Upload PDFs, Word documents, Markdown or plain text. Each file is parsed into passages that keep their page and character offsets.",
  },
  {
    icon: MessageSquareQuote,
    title: "Answers that cite their sources",
    description:
      "Every claim is backed by a numbered citation. Click one and the source document opens, scrolled to the exact passage.",
  },
  {
    icon: ShieldCheck,
    title: "A citation cannot be invented",
    description:
      "A marker that points at no retrieved passage stays plain text, and when nothing relevant is found, the reply saying so is written by CiteSeek rather than the model.",
  },
] as const;

export function Landing({
  primary,
  secondary,
  note,
  closing,
}: LandingCallsToAction) {
  return (
    <main id="main" className="flex flex-1 flex-col">
      <section
        className={pageShell(
          "5xl",
          "relative isolate z-10 flex flex-1 flex-col justify-center py-14 md:grid md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-center md:gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,22rem)] lg:gap-16 lg:py-20",
        )}
      >
        {/* Negative margin because the shell constrains the content width, not
            the background. */}
        <div
          aria-hidden="true"
          className="from-primary/15 absolute inset-0 -z-10 -mx-[calc(50vw-50%)] bg-linear-to-br via-transparent to-transparent"
        />

        {/* In the sm band the graphic is out of flow beside this, and full-width
            copy would run underneath it. */}
        <div className="sm:max-w-[75%] md:max-w-none">
          <h1 className="text-4xl font-semibold tracking-tight text-balance lg:text-5xl">
            Ask your documents. Get answers you can verify.
          </h1>
          <p className="text-muted-foreground mt-6 max-w-2xl text-lg text-pretty">
            CiteSeek streams answers grounded in the files you upload — and
            every sentence links back to the passage it came from, so you never
            have to take the model&apos;s word for it.
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-3">
            {/* Both hrefs vary by actor, and two of the four write. */}
            <Button asChild size="lg">
              {/* The cost is a sentence under the button for a sighted reader
                  and nowhere at all for one moving by links, unless it is named
                  as this one's description. */}
              <Link
                href={primary.href}
                prefetch={prefetchFor(primary.href)}
                aria-describedby={note ? "cta-note" : undefined}
              >
                {primary.label}
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link
                href={secondary.href}
                prefetch={prefetchFor(secondary.href)}
              >
                {secondary.label}
              </Link>
            </Button>
          </div>

          {note && (
            <p id="cta-note" className="text-muted-foreground mt-4 text-sm">
              {note}
            </p>
          )}
        </div>

        {/* Out of flow in the sm band, beside the buttons: stacked it cost 288px
            of height there. A grid column from md. */}
        <HeroGraphic className="pointer-events-none absolute right-0 -bottom-12 hidden h-auto w-64 sm:block md:static md:w-full" />
      </section>

      <section
        aria-labelledby="features-heading"
        className="border-border/60 border-t"
      >
        <div className={pageShell("5xl", "py-16")}>
          <h2 id="features-heading" className="sr-only">
            What CiteSeek does
          </h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, description }) => (
              <li key={title}>
                <Card className="h-full">
                  <CardHeader>
                    <Icon
                      aria-hidden="true"
                      className="text-muted-foreground size-5"
                    />
                    <CardTitle className="mt-3">{title}</CardTitle>
                    <CardDescription>{description}</CardDescription>
                  </CardHeader>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section
        aria-labelledby="how-heading"
        className="border-border/60 border-t"
      >
        <div className={pageShell("5xl", "py-16")}>
          <h2
            id="how-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            How a question is answered
          </h2>

          {/* Side by side from lg, where the figure alone ran to the full 64rem
              shell and most of the fold. Grid placement rather than `order`, so
              the steps read first on a wide screen and the explanation sits
              beside the thing it explains. */}
          <div className="mt-8 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-10">
            <figure className="lg:col-start-2 lg:row-start-1">
              {/* Both carry the description: `display: none` keeps the hidden one
                out of the accessibility tree, and describing only the light one
                left a dark-themed reader with nothing. Both from
                `pnpm demo:shots`. */}
              <Frame
                desktop={desktopLight}
                phone={phoneLight}
                className="block dark:hidden"
              />
              <Frame
                desktop={desktopDark}
                phone={phoneDark}
                className="hidden dark:block"
              />
              <figcaption className="text-muted-foreground mt-3 text-sm">
                The source panel, opened from a citation in the demo workspace.
              </figcaption>
            </figure>

            <ol className="mt-10 grid gap-6 sm:grid-cols-3 lg:col-start-1 lg:row-start-1 lg:mt-0 lg:grid-cols-1">
              {steps.map(({ title, body }, index) => (
                <li key={title}>
                  <p className="text-muted-foreground text-sm font-medium">
                    Step {index + 1}
                  </p>
                  <h3 className="mt-1 font-medium">{title}</h3>
                  <p className="text-muted-foreground mt-2 text-sm">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="proof-heading"
        className="border-border/60 border-t"
      >
        <div className={pageShell("5xl", "py-16")}>
          <h2 id="proof-heading" className="sr-only">
            What has been measured
          </h2>
          <dl className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {PROOF.map(({ value, label }) => (
              <div key={label}>
                <dt className="text-3xl font-semibold tracking-tight tabular-nums">
                  {value}
                </dt>
                <dd className="text-muted-foreground mt-2 text-sm">{label}</dd>
              </div>
            ))}
          </dl>
          <p className="text-muted-foreground mt-8 text-sm">
            Measured rather than asserted: the method behind each number, and
            what it does not cover, is in the{" "}
            {/* The README, not `/about`, which carries no numbers by design —
                two copies of a measurement is one copy that goes stale. */}
            <a
              href={`${REPOSITORY_URL}#numbers`}
              className="hover:text-foreground underline"
            >
              README&apos;s Numbers section
            </a>
            .
          </p>
        </div>
      </section>

      <section
        aria-labelledby="guarantee-heading"
        className="border-border/60 border-t"
      >
        <div className={pageShell("5xl", "py-16 md:max-w-3xl")}>
          <h2
            id="guarantee-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            How that guarantee is built
          </h2>
          <div className="text-muted-foreground mt-4 space-y-4 text-base">
            <p>
              The passages are retrieved and sent to your browser before the
              model writes a word. A marker in the answer resolves against that
              payload, so it points at a passage that already existed — the
              model chooses which to cite, and cannot cite what it was not
              given.
            </p>
            <p>
              A marker that resolves to nothing stays plain text rather than
              becoming a link, so a number the model invented cannot present
              itself as a source. Neither can a marker in a reply that opens in
              the form the model is told to use for declining: none of them
              becomes a link, and the reply says why, even when it then answers
              correctly, as can happen mid-conversation.
            </p>
            <p>
              And when nothing retrieved is relevant enough, no answer is
              generated at all: the reply saying so is written by CiteSeek, not
              by the model.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="local-heading"
        className="border-border/60 border-t"
      >
        <div className={pageShell("5xl", "py-16 md:max-w-3xl")}>
          <h2
            id="local-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            Or keep the documents in your browser
          </h2>
          <p className="text-muted-foreground mt-4 text-base">
            Local mode runs the model on your machine, so the text of a document
            never leaves it — the one claim here that is sovereignty rather than
            a region on a map. It is experimental, and{" "}
            {/* A plain anchor: /local needs the headers its own response
                carries, and a client navigation keeps the previous page's
                (ADR 028). */}
            <a href="/local" className="hover:text-foreground underline">
              the page says what it measures
            </a>
            .
          </p>
        </div>
      </section>

      <section
        aria-labelledby="closing-heading"
        className="border-border/60 border-t"
      >
        <div className={pageShell("5xl", "py-16 md:max-w-3xl")}>
          <h2
            id="closing-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            {closing.heading}
          </h2>
          <p className="text-muted-foreground mt-4 text-base">{closing.body}</p>
          <Button asChild size="lg" className="mt-8">
            <Link
              href={closing.action.href}
              prefetch={prefetchFor(closing.action.href)}
            >
              {closing.action.label}
            </Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
