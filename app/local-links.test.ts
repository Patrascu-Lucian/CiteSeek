import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

const files = ["app", "components"]
  .flatMap((folder) =>
    readdirSync(join(ROOT, folder), { recursive: true }).map((file) =>
      join(folder, String(file)),
    ),
  )
  .filter((file) => /(?<!\.test)\.tsx?$/.test(file))
  .filter((file) => file !== join("app", "sitemap.ts"));

// Every mention in these two folders, not every <Link>: a `router.push` or a nav
// item's `href` is a client navigation too, and keeps the previous page's policy.
const MENTION = /["'`]\/local(?=["'`?#])/g;
const ANCHOR = /<a\s(?:[^>]|=>)*?\bhref=\{?["'`]\/local(?=["'`?#])/g;

const countIn = (text: string) => ({
  mentions: text.match(MENTION)?.length ?? 0,
  anchors: text.match(ANCHOR)?.length ?? 0,
});

it("leads to /local only by plain anchors, which load its own policy (ADR 028)", () => {
  const leading = files
    .map((file) => ({
      file,
      ...countIn(readFileSync(join(ROOT, file), "utf8")),
    }))
    .filter(({ mentions }) => mentions > 0);

  expect(leading).not.toEqual([]);
  expect(
    leading.filter(({ mentions, anchors }) => mentions !== anchors),
  ).toEqual([]);
});

it.each([
  ['<a href="/local">', true],
  ['<a\n  onClick={() => close()}\n  href={"/local"}\n>', true],
  ['<Link href="/local">', false],
  ["<Link href={`/local?from=${from}`}>", false],
  ["router.push(`/local`)", false],
  ['{ href: "/local", label: "Local mode" }', false],
])("reads %s", (code, isAnchor) => {
  expect(countIn(code)).toEqual({ mentions: 1, anchors: isAnchor ? 1 : 0 });
});
