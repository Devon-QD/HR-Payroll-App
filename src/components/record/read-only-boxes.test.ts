import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Read-only box lint (round 4 "clean record"). Read views show plain
 * label/value text (DetailList in `src/components/record/detail.tsx`); input
 * styling is only for real form inputs. This guards against the grey
 * read-only `Field` boxes coming back.
 */

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SCAN_ROOTS = ["app", "src", "components"];

function collect(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) collect(full, out);
    else if (/\.(tsx|ts|css)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

const files = SCAN_ROOTS.flatMap((root) => collect(path.join(REPO_ROOT, root))).map(
  (file) => ({
    file: path.relative(REPO_ROOT, file).split(path.sep).join("/"),
    text: readFileSync(file, "utf8"),
  }),
);

describe("read-only box lint", () => {
  it("has no retired grey value-box classes (nx-field-*)", () => {
    const hits = files
      .filter(({ text }) => /\bnx-field(-value|-grid|-label|-hint)?\b/.test(text))
      .map(({ file }) => file);
    expect(hits).toEqual([]);
  });

  it("record-shell no longer exports Field / FieldGrid", () => {
    const shell = files.find(({ file }) => file === "src/components/record/record-shell.tsx");
    expect(shell?.text).toBeDefined();
    expect(shell!.text).not.toMatch(/export function (Field|FieldGrid)\b/);
  });

  it("record pages do not show values in read-only inputs", () => {
    const recordFiles = files.filter(
      ({ file, text }) =>
        file.endsWith(".tsx") &&
        /from "@\/src\/components\/record\/(detail|record-shell|record-band)"/.test(text),
    );
    expect(recordFiles.length).toBeGreaterThan(5);
    const readOnlyInput = /<(Input|Textarea|input|textarea)\b[^>]*\breadOnly\b/;
    const hits = recordFiles
      .filter(({ text }) => readOnlyInput.test(text))
      .map(({ file }) => file);
    expect(hits).toEqual([]);
  });
});
