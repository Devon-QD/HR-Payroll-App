import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { buildChangelog, type ChangelogEntry } from "@/src/modules/admin/lib/changelog";

/** Build-time only (script and test): reads the notes and the deployment log. */
export function changelogFromRepo(root: string): ChangelogEntry[] {
  const dir = join(root, "docs", "releases");
  const notes = readdirSync(dir)
    .filter((name) => /^v\d+\.\d+\.\d+\.md$/.test(name))
    .map((name) => readFileSync(join(dir, name), "utf8"));
  const deploymentLog = readFileSync(join(root, "deploy", "RELEASING.md"), "utf8");
  return buildChangelog({ notes, deploymentLog });
}

export const CHANGELOG_GENERATED_PATH = join("src", "modules", "admin", "data", "changelog.generated.json");
