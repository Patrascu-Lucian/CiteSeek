import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/* Pins whose reason lives in a comment, checked here so the reason cannot
   outlive it. Read as text, like `README.test.ts` reads the README: no YAML
   parser is a dependency. */
const read = (file: string) =>
  readFileSync(join(import.meta.dirname, file), "utf8");

const workspace = read("pnpm-workspace.yaml");
const lockfile = read("pnpm-lock.yaml");

const postinstall =
  /^allowBuilds:\n(?: {2}.+\n)*? {2}onnxruntime-node: (true|false)$/m.exec(
    workspace,
  )?.[1];

const admZipVersions = [
  ...lockfile.matchAll(/^ {2}adm-zip@(\d+\.\d+\.\d+):/gm),
].map((match) => match[1]!);

/** Both advisories against it are affected up to 0.6.0 and clear at 0.6.1. */
const admZipAffected = (version: string) => {
  const [major, minor, patch] = version.split(".").map(Number) as [
    number,
    number,
    number,
  ];
  return major * 1_000_000 + minor * 1_000 + patch <= 6_000;
};

describe("the adm-zip floor", () => {
  it("finds what it checks, rather than passing on a pattern that no longer matches", () => {
    expect(
      admZipVersions.length,
      "no adm-zip entry in the lockfile",
    ).toBeGreaterThan(0);
    expect(
      postinstall,
      "no onnxruntime-node line under allowBuilds",
    ).toBeDefined();
  });

  it("keeps denied the only postinstall that calls adm-zip", () => {
    // It extracts an archive it downloaded, which is where both advisories
    // land. Allowing it puts adm-zip back on a path this project runs.
    expect(postinstall).toBe("false");
  });

  it("stays above the versions both advisories name", () => {
    expect(admZipVersions.filter(admZipAffected)).toEqual([]);
  });
});

/* pnpm adds to this list itself and never removes from it, so an entry outlives
   the version it was for and waits as an exemption for anything that matches. */
const releaseAgeList =
  /^minimumReleaseAgeExclude:(?: \[\]$|\n((?: {2}- .+\n?)+))/m.exec(workspace);

const releaseAgeExclusions = (releaseAgeList?.[1] ?? "")
  .split("\n")
  .map((line) => line.replace(/^ {2}- |['"]/g, "").trim())
  .filter(Boolean);

/** Top-level lockfile keys, such as `jsdom@30.0.1`, with YAML quotes removed. */
const locked = new Set(
  [...lockfile.matchAll(/^ {2}'?([^\s'][^']*?)'?:$/gm)].map(
    (match) => match[1]!,
  ),
);

/** pnpm writes `name@version`, or `name@a || b` for several versions. */
const installed = (entry: string) => {
  const at = entry.lastIndexOf("@");
  const name = entry.slice(0, at);
  const versions = entry.slice(at + 1).split("||");

  return (
    at > 0 &&
    versions.every((version) => locked.has(`${name}@${version.trim()}`))
  );
};

describe("the release-age exclusions", () => {
  it("finds the list, rather than passing on a pattern that no longer matches", () => {
    expect(releaseAgeList, "no minimumReleaseAgeExclude list").not.toBeNull();
  });

  it("names only versions the lockfile still installs", () => {
    expect(releaseAgeExclusions.filter((entry) => !installed(entry))).toEqual(
      [],
    );
  });
});

/* The override exists because `typed-rest-client` pins qs exactly at 6.15.1,
   which is what made the advisory unfixable by a bump. It is retired when the
   lockfile stops holding an affected copy on its own. */
const qsVersions = [...lockfile.matchAll(/^ {2}qs@(\d+\.\d+\.\d+):/gm)].map(
  (match) => match[1]!,
);

/** Affected >=6.11.1 <=6.15.1; the null guard lands in 6.15.2. */
const vulnerable = (version: string) => {
  const [major, minor, patch] = version.split(".").map(Number) as [
    number,
    number,
    number,
  ];
  const n = major * 1_000_000 + minor * 1_000 + patch;
  return n >= 6_011_001 && n <= 6_015_001;
};

describe("the qs override", () => {
  it("finds the versions it checks, rather than passing on an empty list", () => {
    expect(qsVersions.length).toBeGreaterThan(0);
  });

  it("leaves no copy in the range the DoS affects", () => {
    expect(qsVersions.filter(vulnerable)).toEqual([]);
  });
});

/* Affected >=7.0.0 <11.0.1 (GHSA-g3hv-75wg-m249) and >=11.0.6 <11.0.10
   (GHSA-3924-r96c-gp9w). Not one copy: eslint keeps its 3.x, below both. */
const minimatchVersions = [
  ...lockfile.matchAll(/^ {2}minimatch@(\d+\.\d+\.\d+):/gm),
].map((match) => match[1]!);

describe("the minimatch advisories", () => {
  it("finds the versions it checks, rather than passing on an empty list", () => {
    expect(minimatchVersions.length).toBeGreaterThan(0);
  });

  it("leaves no copy in the range the globparts advisory affects", () => {
    const affected = (version: string) =>
      version.localeCompare("7.0.0", undefined, { numeric: true }) >= 0 &&
      version.localeCompare("11.0.1", undefined, { numeric: true }) < 0;

    expect(minimatchVersions.filter(affected)).toEqual([]);
  });

  it("leaves no copy in the range the cache-key advisory affects", () => {
    const affected = (version: string) =>
      version.localeCompare("11.0.6", undefined, { numeric: true }) >= 0 &&
      version.localeCompare("11.0.10", undefined, { numeric: true }) < 0;

    expect(minimatchVersions.filter(affected)).toEqual([]);
  });
});

/* Affected below 6.0.7, and from 7.0.0 below 7.1.0 (GHSA-ghv9-86vm-4v8m). */
const crossSpawnVersions = [
  ...lockfile.matchAll(/^ {2}cross-spawn@(\d+\.\d+\.\d+):/gm),
].map((match) => match[1]!);

describe("the cross-spawn override", () => {
  it("finds the versions it checks, rather than passing on an empty list", () => {
    expect(crossSpawnVersions.length).toBeGreaterThan(0);
  });

  it("leaves no copy in the range the batch-file advisory affects", () => {
    const below = (version: string, bound: string) =>
      version.localeCompare(bound, undefined, { numeric: true }) < 0;
    const affected = (version: string) =>
      below(version, "6.0.7") ||
      (!below(version, "7.0.0") && below(version, "7.1.0"));

    expect(crossSpawnVersions.filter(affected)).toEqual([]);
  });
});

/* An advisory floor and a dedupe at once: a second copy above the floor passes
   every floor check, which is how #472 brought back two of each unnoticed. So
   every package `overrides` names has to resolve to one version, read from the
   override list itself so a new entry is checked without editing this file. */
const overridden = [
  ...(/^overrides:\n((?:(?: {2}.*)?\n)+)/m.exec(workspace)?.[1] ?? "").matchAll(
    /^ {2}([a-z0-9@/._-]+): /gm,
  ),
].map((match) => match[1]!);

const lockedVersions = new Map<string, Set<string>>();
for (const [, name, version] of lockfile.matchAll(
  /^ {2}'?(@?[^@\s']+)@(\d+\.\d+\.\d+)/gm,
)) {
  lockedVersions.set(
    name!,
    (lockedVersions.get(name!) ?? new Set<string>()).add(version!),
  );
}

const versionsOf = (name: string) => [...(lockedVersions.get(name) ?? [])];

describe("the overrides", () => {
  it("finds the list, rather than passing on a pattern that no longer matches", () => {
    expect(overridden).toEqual(
      expect.arrayContaining(["postcss", "qs", "vite"]),
    );
  });

  it("leave one copy of each package they name", () => {
    expect(
      overridden
        .map((name) => [name, versionsOf(name)] as const)
        .filter(([, versions]) => versions.length !== 1),
    ).toEqual([]);
  });

  // GHSA-p4f5-76q4-ffq7's fix is in Rolldown 1.2.17, not in vite itself.
  it("keep vite at 8.3.7 or above, and its Rolldown at 1.2.17 or above", () => {
    const below = (floor: string) => (version: string) =>
      version.localeCompare(floor, undefined, { numeric: true }) < 0;

    expect(versionsOf("vite").filter(below("8.3.7"))).toEqual([]);
    expect(versionsOf("rolldown").filter(below("1.2.17"))).toEqual([]);
  });
});
