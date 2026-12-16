import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Browser components must not import a module that loads a server-only heavy
 * library: the bundler then ships that library to every visitor of the page.
 * (v0.161.0: the bank export settings editor imported one constant from
 * first-citizens-export.ts and sent the whole Excel library, 1.4 MB, to the
 * browser.) This checks each "use client" file and the project modules it
 * imports directly.
 */
const ROOT = path.resolve(__dirname, "../..");
const SCANNED = ["app", "src", "components", "hooks", "lib"];
const SERVER_ONLY = ["exceljs", "mammoth", "playwright", "playwright-core", "sharp", "nodemailer", "pg"];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

/** Static import/export-from specifiers; `import type` is erased and skipped. */
function importsOf(source: string): string[] {
  const found: string[] = [];
  const pattern = /^\s*(?:import|export)\s+(type\s+)?(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm;
  for (const match of source.matchAll(pattern)) {
    if (!match[1]) found.push(match[2]);
  }
  return found;
}

function resolveLocal(specifier: string, fromFile: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(ROOT, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // try the next form
    }
  }
  return null;
}

const isServerOnly = (specifier: string) =>
  SERVER_ONLY.some((name) => specifier === name || specifier.startsWith(`${name}/`));

describe("browser bundles", () => {
  it("no client component reaches a server-only library through a direct import", () => {
    const files = SCANNED.flatMap((dir) => {
      try {
        return sourceFiles(path.join(ROOT, dir));
      } catch {
        return [];
      }
    });
    const problems: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (!/^\s*["']use client["']/.test(source)) continue;
      for (const specifier of importsOf(source)) {
        if (isServerOnly(specifier)) {
          problems.push(`${path.relative(ROOT, file)} imports ${specifier}`);
          continue;
        }
        const local = resolveLocal(specifier, file);
        if (!local) continue;
        const inner = readFileSync(local, "utf8");
        // Server actions run on the server; importing them sends only a reference.
        if (/^\s*["']use server["']/.test(inner)) continue;
        const heavy = importsOf(inner).filter(isServerOnly);
        if (heavy.length > 0) {
          problems.push(`${path.relative(ROOT, file)} → ${path.relative(ROOT, local)} imports ${heavy.join(", ")}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
