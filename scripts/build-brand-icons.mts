/**
 * Regenerates the app icons from `scripts/brand/mark.svg`. Run by hand, never in CI —
 * same trade as `demo:pdf`, which explains it.
 *
 * A favicon is drawn as-is, so its corners are rounded and transparent. iOS masks
 * `apple-icon` itself, so rounding that one would round it twice.
 */
import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(ROOT, "scripts", "brand", "mark.svg");

/** 180 is Apple's stated size; 512 leaves a retina tab pixels to downscale. */
const OUTPUTS = [
  { file: join(ROOT, "app", "icon.png"), size: 512, rounded: true },
  { file: join(ROOT, "app", "apple-icon.png"), size: 180, rounded: false },
];

/** For crawlers and feed readers that ask for the bare path. Not `app/`: an
 * `app/favicon.ico` is declared in every page's head, and Chromium then shows it
 * in the tab instead of `icon.png`. */
const FAVICON = join(ROOT, "public", "favicon.ico");
const FAVICON_SIZES = [16, 32, 48];

/** PNG frames in an ICO: a 6-byte header, a 16-byte entry per frame, the frames. */
function ico(frames: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);

  const entries = Buffer.alloc(16 * frames.length);
  let offset = header.length + entries.length;
  frames.forEach(({ size, png }, i) => {
    entries.writeUInt8(size, 16 * i);
    entries.writeUInt8(size, 16 * i + 1);
    entries.writeUInt16LE(1, 16 * i + 4);
    entries.writeUInt16LE(32, 16 * i + 6);
    entries.writeUInt32LE(png.length, 16 * i + 8);
    entries.writeUInt32LE(offset, 16 * i + 12);
    offset += png.length;
  });

  return Buffer.concat([header, entries, ...frames.map(({ png }) => png)]);
}

const svg = await readFile(SOURCE, "utf8");

const browser = await chromium.launch();
try {
  const render = async (size: number, rounded: boolean) => {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });

    // The override follows the SVG so it wins on order alone.
    await page.setContent(
      `<style>html,body{margin:0;padding:0}svg{display:block;width:${size}px;height:${size}px}</style>` +
        svg +
        (rounded ? "" : "<style>.ground{rx:0}</style>"),
      { waitUntil: "load" },
    );

    const png = await page.screenshot({ type: "png", omitBackground: rounded });
    await page.close();
    return png;
  };

  for (const { file, size, rounded } of OUTPUTS) {
    await writeFile(file, await render(size, rounded));
    console.log(`Wrote ${file} at ${size}px${rounded ? "" : ", square"}.`);
  }

  const frames = [];
  for (const size of FAVICON_SIZES) {
    frames.push({ size, png: await render(size, true) });
  }
  await writeFile(FAVICON, ico(frames));
  console.log(`Wrote ${FAVICON} at ${FAVICON_SIZES.join(", ")}px.`);
} finally {
  await browser.close();
}
