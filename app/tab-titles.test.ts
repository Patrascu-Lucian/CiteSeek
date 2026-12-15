import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

/** Source files under `folder`, tests left out. */
function sources(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { recursive: true })
    .map(String)
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(folder, file));
}

const holding = (files: string[], pattern: RegExp) =>
  files.filter((file) => pattern.test(readFileSync(join(ROOT, file), "utf8")));

describe("tab titles stay fixed strings (ADR 067)", () => {
  it("no page computes its metadata", () => {
    expect(holding(sources("app"), /\bgenerateMetadata\b/)).toEqual([]);
  });

  it("no script sets the document's title", () => {
    const files = [
      ...sources("app"),
      ...sources("components"),
      ...sources("lib"),
    ];

    expect(holding(files, /document\.title\s*=/)).toEqual([]);
  });

  // React 19 hoists a <title> rendered anywhere into the head.
  it("no component renders a title element", () => {
    const files = [...sources("app"), ...sources("components")];

    expect(holding(files, /<title[\s>]/)).toEqual([]);
  });
});
