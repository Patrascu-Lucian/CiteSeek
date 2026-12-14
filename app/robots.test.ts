import { readdirSync } from "node:fs";
import { basename, dirname, sep } from "node:path";
import { describe, expect, it } from "vitest";

import { SIDE_EFFECT_ROUTES } from "@/lib/links";

import robots from "./robots";
import sitemap from "./sitemap";

const rules = robots().rules;
const disallowed = (Array.isArray(rules) ? rules[0]! : rules)
  .disallow as string[];
const urls = sitemap().map((entry) => entry.url);

describe("what crawlers are told to skip", () => {
  // A crawl of one mints a guest session, or follows a redirect to a 404.
  it("covers every GET that writes", () => {
    for (const route of SIDE_EFFECT_ROUTES) {
      expect(disallowed).toContain(route);
    }
  });

  it("keeps the API and the account page out", () => {
    expect(disallowed).toContain("/api/");
    expect(disallowed).toContain("/account");
  });

  it("keeps the holding page out of the index", () => {
    // Reachable directly whether maintenance is on, and an indexed one
    // outlives the maintenance it announced.
    expect(disallowed).toContain("/maintenance");
  });

  it("points at the sitemap absolutely, or it cannot be fetched", () => {
    expect(robots().sitemap).toMatch(/^https?:\/\/.+\/sitemap\.xml$/);
  });
});

/** Every page the app routes, as its path: route groups dropped, dynamic
 * segments as written, and private `_` folders skipped, as Next skips them. */
function routedPages(): string[] {
  return readdirSync(import.meta.dirname, { recursive: true })
    .map(String)
    .filter((file) => basename(file) === "page.tsx")
    .map((file) => dirname(file).split(sep))
    .filter((segments) => !segments.some((segment) => segment.startsWith("_")))
    .map((segments) => {
      const path = segments.filter(
        (segment) => segment !== "." && !/^\(.+\)$/.test(segment),
      );
      return `/${path.join("/")}`;
    })
    .sort();
}

/** Never offered to a crawler: signed-in pages, the steps of signing in, and
 * the holding page. */
const NOT_LISTED = [
  "/account",
  "/check-your-email",
  "/demo-unavailable",
  "/maintenance",
  "/sign-in",
  "/w/[workspaceId]",
  "/w/[workspaceId]/c/[chatId]",
  "/w/[workspaceId]/usage",
];

describe("what the sitemap offers", () => {
  // A list pinned by hand let /contact go unlisted for three months: every page
  // the app routes now has to be listed, or named above as not listed.
  it("lists or names every page the app routes, and nothing else", () => {
    const listed = urls.map((url) => new URL(url).pathname);

    expect([...listed, ...NOT_LISTED].sort()).toEqual(routedPages());
  });

  /* A sitemap and a disallow rule that disagree is a worse signal than either
     alone — the crawler is invited and refused in the same breath. */
  it("offers nothing it also forbids", () => {
    for (const url of urls) {
      const path = new URL(url).pathname;
      for (const rule of disallowed) {
        expect(path.startsWith(rule)).toBe(false);
      }
    }
  });

  it("uses absolute URLs, which the format requires", () => {
    for (const url of urls) expect(url).toMatch(/^https?:\/\//);
  });
});
