import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { measure } from "../../scripts/ci/lib/architecture.mjs";

// Acceptance line -> test (`describe::test`):
// A1 generator function size::no generator function is long or wide
// A2 generator function size::no generator function is long or wide
//
// A1 reads `longFunctions`, A2 reads `wideFunctions` of the real tree. The limits are the ratchet's own
// (100 lines, 5 positional parameters); their boundaries are proved in architecture.test.ts.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SLOW = 180_000;
const GENERATOR = "packages/core/src/generator/";

describe("generator function size", () => {
  it("the ratchet lists no long generator file", { timeout: SLOW }, () => {
    // @ts-expect-error longFiles is not measured yet
    const long = measure(repo).longFiles?.filter((entry: { file: string }) => entry.file.startsWith(GENERATOR));
    expect(long).toEqual([]);
  });

  it("the class doc comment names the file of generateDestroyMethod", () => {
    const source = readFileSync(path.join(repo, GENERATOR, "Generator.ts"), "utf8");
    const before = source.slice(0, source.indexOf("export class Generator {"));
    const classDoc = before.slice(before.lastIndexOf("/**"));
    expect(classDoc).toContain("{@link generateDestroyMethod} (disposalEmitter)");
    expect(classDoc).toContain("{@link generateInitializeMethod} (LifecycleEmitter)");
  });

  it("no generator function is long or wide", { timeout: SLOW }, () => {
    const report = measure(repo);
    const inGenerator = (entry: { file: string }) => entry.file.startsWith(GENERATOR);
    const long = report.longFunctions
      .filter(inGenerator)
      .map((entry) => `${entry.name} (${entry.lines} lines)`);
    expect(long).toEqual([]);
    const wide = report.wideFunctions
      .filter(inGenerator)
      .map((entry) => `${entry.name} (${entry.parameters} parameters)`);
    expect(wide).toEqual([]);
  });
});
