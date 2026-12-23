import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { measure } from "../../scripts/ci/lib/architecture.mjs";

// Acceptance line -> test (`describe::test`):
// A1 analyzer function size::no analyzer function is longer than 100 lines
// A2 analyzer function size::no analyzer function has more than 5 parameters
// boundary analyzer function size::an empty tree has no long or wide function
// #403      analyzer function size::no analyzer file is longer than 900 lines, except the config collector
//
// A1 reads `longFunctions`, A2 reads `wideFunctions` of the real tree. The limits are the ratchet's own
// (100 lines, 5 positional parameters); their boundaries are proved in architecture.test.ts.

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SLOW = 180_000;
const ANALYZER = "packages/core/src/analyzer/";
const MAX_FILE_LINES = 900;
/** Not split yet: the line that splits it removes this constant. Relative to `ANALYZER`. */
const UNSPLIT_FILE = "collectors/ConfigCollector.ts";

/** The files over `MAX_FILE_LINES`, counted as `wc -l` counts: one line per newline. `file` is relative to `ANALYZER`. */
function oversizedFiles(files: ReadonlyArray<{ file: string; text: string }>): string[] {
  return files
    .filter(({ file }) => file !== UNSPLIT_FILE)
    .map(({ file, text }) => ({ name: path.basename(file), lines: text.split("\n").length - 1 }))
    .filter(({ lines }) => lines > MAX_FILE_LINES)
    .map(({ name, lines }) => `${name} (${lines} lines)`);
}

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

  it("no analyzer file is longer than 900 lines, except the config collector", () => {
    const text = (lines: number) => "x\n".repeat(lines);
    expect(oversizedFiles([{ file: "a/at.ts", text: text(900) }])).toEqual([]);
    expect(oversizedFiles([{ file: "a/over.ts", text: text(901) }])).toEqual(["over.ts (901 lines)"]);
    expect(oversizedFiles([{ file: UNSPLIT_FILE, text: text(901) }])).toEqual([]);

    const files = readdirSync(path.join(repo, ANALYZER), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(path.join(repo, ANALYZER), path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
      .map((file) => ({ file, text: readFileSync(path.join(repo, ANALYZER, file), "utf8") }));
    expect(files.map(({ file }) => file)).toContain(UNSPLIT_FILE);
    expect(oversizedFiles(files)).toEqual([]);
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
