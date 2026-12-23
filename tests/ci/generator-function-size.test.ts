import { readdirSync, readFileSync, statSync } from "node:fs";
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

const MAX_FILE_LINES = 900;

/** The texts over `MAX_FILE_LINES`, counted as `wc -l` counts: one line per line break. */
function longTexts(texts: ReadonlyArray<readonly [name: string, text: string]>): string[] {
  return texts
    .map(([name, text]) => ({ name, lines: text.split("\n").length - 1 }))
    .filter(({ lines }) => lines > MAX_FILE_LINES)
    .map(({ name, lines }) => `${name} (${lines} lines)`);
}

/** Every file under the generator folder, subfolders included, as `[name, text]`. */
function generatorTexts(): Array<[name: string, text: string]> {
  const folder = path.join(repo, GENERATOR);
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => statSync(path.join(folder, name)).isFile())
    .map((name) => [name, readFileSync(path.join(folder, name), "utf8")]);
}

describe("generator function size", () => {
  it("no generator file has more than 900 lines", () => {
    expect(
      longTexts([
        ["at the limit", "line\n".repeat(900)],
        ["one over", "line\n".repeat(901)],
      ]),
    ).toEqual(["one over (901 lines)"]);
    expect(longTexts(generatorTexts())).toEqual([]);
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
