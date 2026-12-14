import { readdirSync } from "node:fs";
import { dirname, join, sep } from "node:path";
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

describe("what the sitemap offers", () => {
  it("lists only pages a stranger can read", () => {
    expect(urls.map((url) => new URL(url).pathname).sort()).toEqual([
      "/",
      "/about",
      "/contact",
      "/local",
      "/privacy",
      "/terms",
    ]);
  });

  // The list above pins what it was given: /contact, added after it, was missing
  // from both for three months. This one reads the routes instead.
  it("lists every page in the marketing route group", () => {
    const route = (file: string) => {
      const folder = dirname(file).split(sep).join("/");
      return folder === "." ? "/" : `/${folder}`;
    };
    const pages = readdirSync(join(import.meta.dirname, "(marketing)"), {
      recursive: true,
    })
      .map(String)
      .filter((file) => file.endsWith("page.tsx"))
      .map(route);

    expect(pages.length).toBeGreaterThan(0);
    expect(urls.map((url) => new URL(url).pathname)).toEqual(
      expect.arrayContaining(pages),
    );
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
