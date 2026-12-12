import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { isDownloadPath } from "@/src/lib/download-path";

const ROOT = process.cwd();

function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
  );
}

/** app/payroll/runs/[id]/pdf/route.ts → /payroll/runs/x1/pdf */
function toPath(file: string): string {
  return file
    .replace(/^app/, "")
    .replace(/\/(route\.ts|page\.tsx)$/, "")
    .replace(/\/\([^/]+\)/g, "")
    .replace(/\[+[^\]]+\]+/g, "x1");
}

const appFiles = walk("app");
const routes = appFiles.filter((file) => /\/route\.ts$/.test(file)).map(toPath);
const pages = appFiles.filter((file) => /\/page\.tsx$/.test(file)).map(toPath);

describe("isDownloadPath", () => {
  it("knows every file route, so a new download is never linked as a page", () => {
    const missed = routes.filter((path) => !path.startsWith("/api/") && !isDownloadPath(path));
    expect(missed).toEqual([]);
  });

  it("never takes a page for a download", () => {
    expect(pages.filter(isDownloadPath)).toEqual([]);
  });

  it("ignores the query and leaves other sites alone", () => {
    expect(isDownloadPath("/assets/export?status=IN_REPAIR")).toBe(true);
    expect(isDownloadPath("/assets?next=/assets/export")).toBe(false);
    expect(isDownloadPath("https://example.com/export")).toBe(false);
  });
});

describe("links to downloads", () => {
  it("do not use next/link directly", () => {
    // Names and endings that carry a file address in this codebase.
    const fileHref =
      /<Link\b[^<]*?href=(\{[^}]*\b(downloadHref|pdfHref|exportHref|fcbWorksheetHref)\b|["{`][^"}]*\/(export|bank-export|bank-export-xlsx|pdf|zip|download)\b(?!-))/;
    const offenders = [...walk("app"), ...walk("src")]
      .filter((file) => file.endsWith(".tsx"))
      .filter((file) => {
        const source = readFileSync(join(ROOT, file), "utf8");
        return /import Link from "next\/link"/.test(source) && fileHref.test(source);
      });
    expect(offenders).toEqual([]);
  });
});
