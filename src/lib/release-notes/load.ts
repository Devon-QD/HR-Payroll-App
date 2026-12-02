import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { compareReleaseFiles } from "./parse";

const RELEASES_DIR = path.join(process.cwd(), "docs", "releases");

/**
 * The release notes for `version` (e.g. "0.14.0"), or the newest notes when
 * that version has none (dev builds). Shipped in the standalone image via
 * `outputFileTracingIncludes` in next.config.ts.
 */
export async function loadReleaseNotes(
  version: string,
): Promise<{ version: string; markdown: string } | null> {
  let files: string[];
  try {
    files = (await readdir(RELEASES_DIR)).filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name));
  } catch {
    return null;
  }
  if (files.length === 0) return null;
  const wanted = `v${version}.md`;
  const file = files.includes(wanted) ? wanted : files.sort(compareReleaseFiles)[0];
  try {
    const markdown = await readFile(path.join(RELEASES_DIR, file), "utf8");
    return { version: file.slice(1, -3), markdown };
  } catch {
    return null;
  }
}
