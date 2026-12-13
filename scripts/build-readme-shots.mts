/**
 * Regenerates the README screenshots and the landing page's frames. By hand
 * (`pnpm demo:shots`), never in CI.
 *
 * **Needs the real providers.** The fake embedder retrieves the wrong passage —
 * tolerable to every E2E assertion, not to a picture of a citation
 * (`docs/code-review-notes.md`). So output is not reproducible and each run
 * spends quota. `SHOTS_BASE_URL` picks the target.
 */
import { chromium, devices, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE_URL = process.env.SHOTS_BASE_URL ?? "https://citeseek.app";

const OUTPUT_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "docs",
  "images",
);

// 1×, since these at 2× run to about a megabyte. 1280 is past the header's `md`
// breakpoint, so the nav is the desktop one rather than the hamburger. 900 cut
// the composer in half — survivable while it was an empty box, and not once the
// send button moved inside it.
const VIEWPORT = { width: 1280, height: 960 };

// The panel alone: at 1280 the answer's markers sit under it. 4:5 on a phone,
// so the frame does not pass for the reader's own screen.
const LANDING_DESKTOP = { width: 576, height: 432 };
const LANDING_PHONE = { width: 390, height: 488 };

/** Answered by the seeded handbook, and phrased the way someone would ask. */
const QUESTION = "What can I claim back for a hotel, and do I need a receipt?";

const THEME_COOKIE = "citeseek_theme";

/** Radix animates the sheet in. A shot taken on `visible` catches it mid-slide,
 * cropped at the frame edge — poll the box until it stops moving instead. */
async function waitUntilStill(page: Page, selector: string) {
  let previous = "";

  for (let attempt = 0; attempt < 20; attempt++) {
    const box = await page.locator(selector).first().boundingBox();
    const current = JSON.stringify(box);

    if (box && current === previous) return;

    previous = current;
    await page.waitForTimeout(100);
  }
}

/** A palette flip starts CSS transitions, and a shot taken mid-transition mixes
 * the two palettes: a frame for them to start, then wait for them to end. */
async function setPalette(page: Page, colorScheme: "light" | "dark") {
  await page.emulateMedia({ colorScheme });
  await page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          !(animation instanceof CSSTransition) ||
          animation.playState !== "running",
      ),
  );
}

async function frame(
  page: Page,
  name: string,
  size: { width: number; height: number },
) {
  const sheet = await page.getByRole("dialog").boundingBox();

  if (sheet?.width !== size.width) {
    throw new Error(
      `The panel is ${sheet?.width}px wide and ${name}.png ${size.width}px. ` +
        "Change the frame and the sizes landing.tsx declares together.",
    );
  }

  // The panel centers the passage, which puts it below a frame this short.
  await page
    .getByRole("dialog")
    .locator("mark")
    .evaluate((mark) => {
      mark.scrollIntoView({ block: "start", behavior: "instant" });
      mark.closest("[role='region']")?.scrollBy({
        top: -parseFloat(getComputedStyle(mark).lineHeight),
        behavior: "instant",
      });
    });

  await page.screenshot({
    path: join(OUTPUT_DIR, `${name}.png`),
    clip: { x: sheet.x, y: sheet.y, ...size },
  });
  console.log(`  wrote ${name}.png`);
}

const browser = await chromium.launch();

try {
  await mkdir(OUTPUT_DIR, { recursive: true });

  console.log(`Shooting ${BASE_URL}`);

  /** One question per pixel density: `system` leaves the palette to
   * `prefers-color-scheme` (ADR 018), so `emulateMedia` flips it in place. */
  const capture = async (target: "readme" | "landing") => {
    const landing = target === "landing";
    const context = await browser.newContext({
      ...devices["Desktop Chrome"],
      viewport: VIEWPORT,
      // next/image resizes the landing frames for each reader; GitHub serves the
      // README's as they are.
      deviceScaleFactor: landing ? 2 : 1,
      // A phone's overlay scrollbars: a desktop context keeps a 10px gutter, which
      // narrows the panel to 380 at phone width.
      isMobile: landing,
      baseURL: BASE_URL,
      colorScheme: "light",
    });

    await context.addCookies([
      { name: THEME_COOKIE, value: "system", url: BASE_URL },
    ]);

    const page = await context.newPage();
    const shot = async (name: string) => {
      await page.screenshot({ path: join(OUTPUT_DIR, `${name}.png`) });
      console.log(`  wrote ${name}.png`);
    };

    try {
      // `/demo` mints the guest cookie and redirects. Going straight to `/w/<id>`
      // would be bounced to sign-in and shoot that instead.
      await page.goto("/demo");
      await page
        .getByText(/northwind-remote-work-handbook\.pdf/i)
        .first()
        .waitFor({ state: "visible", timeout: 30_000 });

      await page
        .getByRole("textbox", { name: /ask a question/i })
        .fill(QUESTION);
      await page.getByRole("button", { name: /send/i }).click();

      // The chip, not the text: an answer citing nothing is a refusal, and
      // failing here is what stops a README image showing the feature not working.
      const chip = page.getByRole("button", { name: /^Citation 1:/ });
      await chip.waitFor({ state: "visible", timeout: 60_000 });

      // The first chip lands while the rest of the answer is still arriving.
      // Stop is rendered only while streaming, so its absence is the end of it —
      // a timeout here would be a guess that gets shorter than the model on a
      // slow day.
      await page
        .getByRole("button", { name: /^stop$/i })
        .waitFor({ state: "hidden", timeout: 60_000 });

      // Sending scrolls the composer into view, which puts the header off-frame.
      // The header is half of what these shots are showing.
      await page.evaluate(() => {
        window.scrollTo(0, 0);
      });

      if (!landing) await shot("answer");

      await chip.click();

      const panel = page.getByRole("region", { name: /source text of/i });
      await panel.waitFor({ state: "visible" });
      await waitUntilStill(page, "[role='dialog']");

      // Shown when the stored quote no longer matches the live document. True and
      // useful, and not what a reader should meet first in a README.
      if (
        await page
          .getByText(/has changed since the answer was written/i)
          .isVisible()
      ) {
        throw new Error(
          "The source panel is showing its document-changed warning — the fixture " +
            "and the stored citations disagree. Reseed the demo before shooting.",
        );
      }

      if (landing) {
        await frame(page, "landing-desktop", LANDING_DESKTOP);
        await setPalette(page, "dark");
        await frame(page, "landing-desktop-dark", LANDING_DESKTOP);
        await page.setViewportSize(devices["iPhone 12"].viewport);
        await waitUntilStill(page, "[role='dialog']");
        await frame(page, "landing-phone-dark", LANDING_PHONE);
        await setPalette(page, "light");
        await frame(page, "landing-phone", LANDING_PHONE);
      } else {
        await shot("source");
        await setPalette(page, "dark");
        await shot("dark");
      }
    } finally {
      await context.close();
    }
  };

  await capture("readme");
  await capture("landing");

  console.log(`\nSeven shots in ${OUTPUT_DIR}. Open them — a wrong crop or a`);
  console.log("half-written sentence is not something any assertion reports.");
} finally {
  await browser.close();
}
