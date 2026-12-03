import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Token lint. Components colour themselves through semantic tokens
 * (`bg-primary`, `text-muted-foreground`, `border-warning`, …) so the
 * organisation theme reaches every screen. Raw Tailwind palette classes
 * (`bg-blue-500`, `text-emerald-700`, …) bypass the theme.
 *
 * Existing uses are listed in RAW_PALETTE_ALLOWANCE with their current count
 * (a ratchet): counts may go down, never up, and no new file may add one.
 * Lower the number (or delete the entry) when you clean a file up.
 */

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SCAN_ROOTS = ["app", "src", "components"];

const PALETTE_CLASS =
  /(?<![\w-])(?:[a-z-]+:)*(?:bg|text|border(?:-[trblxyse])?|ring(?:-offset)?|fill|stroke|from|via|to|outline|decoration|divide|shadow|accent|caret|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)(?![\w-])/g;

const DARK_VARIANT = /(?<=[\s"'`])dark:[^\s"'`]+/g;

/**
 * Allowed raw palette classes per file (current counts, Dec 2026).
 * - Print documents: fixed black-on-white output that must not follow the
 *   theme (print pages stay visually unchanged).
 * - Categorical maps: per-module accents and workforce categories need
 *   several distinct hues; they move to chart/category tokens with the
 *   Overview and Record templates (Phase B L5/L7).
 * - Sign-in: white card on the branded backdrop.
 */
const RAW_PALETTE_ALLOWANCE: Record<string, number> = {
  // categorical maps
  "src/config/page-accents.ts": 52,
  "src/modules/hr/lib/workforce-category.ts": 12,
  // print documents
  "src/modules/payroll/components/annual-paye-projection-print-document.tsx": 17,
  "src/modules/reports/components/report-print-table.tsx": 9,
  "src/modules/hr/components/job-description-document-view.tsx": 8,
  "src/modules/payroll/components/print/payroll-report-print-content.tsx": 7,
  "src/modules/payroll/components/print/pay-run-paysheet-print-content.tsx": 6,
  "src/modules/reports/components/report-print-view.tsx": 5,
  "src/modules/reports/components/print/phase1-report-print-content.tsx": 3,
  // sign-in
  "src/modules/auth/components/login-form.tsx": 7,
  "src/modules/auth/components/password-link-forms.tsx": 4,
  "app/login/page.tsx": 1,
};

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectSourceFiles(full, out);
    } else if (
      /\.(tsx?|css)$/.test(entry) &&
      !entry.endsWith(".test.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function scan(pattern: RegExp): Map<string, string[]> {
  const hits = new Map<string, string[]>();
  for (const root of SCAN_ROOTS) {
    for (const file of collectSourceFiles(path.join(REPO_ROOT, root))) {
      if (file.endsWith(".css") && pattern === PALETTE_CLASS) continue;
      const matches = readFileSync(file, "utf8").match(pattern);
      if (matches?.length) {
        hits.set(
          path.relative(REPO_ROOT, file).split(path.sep).join("/"),
          matches,
        );
      }
    }
  }
  return hits;
}

describe("token lint", () => {
  it("has no dark-mode utilities (dark mode is tokens only)", () => {
    const hits = [...scan(DARK_VARIANT).entries()].map(
      ([file, matches]) => `${file}: ${matches.join(" ")}`,
    );
    expect(hits).toEqual([]);
  });

  // The dark token set lives in app/globals.css only (see "Dark theme").
  it("has no .dark selectors in other stylesheets", () => {
    const hits = [...scan(/(^|[\s,>+~(])\.dark\b/gm).entries()]
      .filter(([file]) => file.endsWith(".css") && file !== "app/globals.css")
      .map(([file]) => file);
    expect(hits).toEqual([]);
  });

  it("raw Tailwind palette classes stay within the allowance", () => {
    const hits = scan(PALETTE_CLASS);
    const problems: string[] = [];
    let total = 0;

    for (const [file, matches] of hits) {
      total += matches.length;
      const allowed = RAW_PALETTE_ALLOWANCE[file] ?? 0;
      if (matches.length > allowed) {
        problems.push(
          `${file}: ${matches.length} raw palette class(es), allowed ${allowed} — use semantic tokens instead (${[...new Set(matches)].slice(0, 6).join(" ")})`,
        );
      }
    }

    expect(problems).toEqual([]);
    expect(total).toBeLessThanOrEqual(
      Object.values(RAW_PALETTE_ALLOWANCE).reduce((sum, n) => sum + n, 0),
    );
  });

  it("allowance entries point at real files", () => {
    const hits = scan(PALETTE_CLASS);
    const stale = Object.keys(RAW_PALETTE_ALLOWANCE).filter(
      (file) => !hits.has(file),
    );
    expect(stale).toEqual([]);
  });
});
