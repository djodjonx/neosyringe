import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { measure } from "../../scripts/ci/lib/architecture.mjs";

// Acceptance line -> test (`describe::test`):
// A1 analyzer function size::no analyzer function is longer than 100 lines
// A2 analyzer function size::no analyzer function has more than 5 parameters
// boundary analyzer function size::an empty tree has no long or wide function
// #403      analyzer function size::the ratchet lists no long analyzer file
//
// A1 reads `longFunctions`, A2 reads `wideFunctions` of the real tree. The limits are the ratchet's own
// (100 lines, 5 positional parameters); their boundaries are proved in architecture.test.ts.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SLOW = 180_000;
const ANALYZER = "packages/core/src/analyzer/";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("analyzer function size", () => {
  it("no analyzer function is longer than 100 lines", { timeout: SLOW }, () => {
    const long = measure(repo)
      .longFunctions.filter((entry: { file: string }) => entry.file.startsWith(ANALYZER))
      .map((entry: { name: string; lines: number }) => `${entry.name} (${entry.lines} lines)`);
    expect(long).toEqual([]);
  });

  it("no analyzer function has more than 5 parameters", { timeout: SLOW }, () => {
    const wide = measure(repo)
      .wideFunctions.filter((entry: { file: string }) => entry.file.startsWith(ANALYZER))
      .map((entry: { name: string; parameters: number }) => `${entry.name} (${entry.parameters} parameters)`);
    expect(wide).toEqual([]);
  });

  it("the ratchet lists no long analyzer file", { timeout: SLOW }, () => {
    // @ts-expect-error longFiles is not measured yet
    const long = measure(repo).longFiles?.filter((entry: { file: string }) => entry.file.startsWith(ANALYZER));
    expect(long).toEqual([]);
  });

  it("an empty tree has no long or wide function", () => {
    const root = mkdtempSync(path.join(tmpdir(), "analyzer-size-"));
    roots.push(root);
    mkdirSync(path.join(root, "architecture"));
    cpSync(path.join(repo, "architecture/map.json"), path.join(root, "architecture/map.json"));
    const report = measure(root);
    expect(report.longFunctions).toEqual([]);
    expect(report.wideFunctions).toEqual([]);
  });
});
