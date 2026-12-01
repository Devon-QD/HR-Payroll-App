import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "../../../..");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.tsx?$/.test(entry) && !entry.endsWith(".test.ts")) out.push(full);
  }
  return out;
}

describe("overlay lint", () => {
  it("uses ConfirmDialog / useConfirm instead of native dialogs", () => {
    const offenders = ["app", "src", "components"]
      .flatMap((root) => sourceFiles(path.join(REPO_ROOT, root)))
      .filter((file) =>
        /\bwindow\.(confirm|alert|prompt)\s*\(/.test(readFileSync(file, "utf8")),
      )
      .map((file) => path.relative(REPO_ROOT, file));
    expect(offenders).toEqual([]);
  });
});
