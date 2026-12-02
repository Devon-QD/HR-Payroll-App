/**
 * Regenerate Settings → What's new from docs/releases/*.md and the
 * deployment log (deploy/RELEASING.md). Run after recording a deployment:
 *
 *   npx tsx scripts/build-changelog.ts
 *
 * The unit test `changelog.test.ts` fails while the file is out of date.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { CHANGELOG_GENERATED_PATH, changelogFromRepo } from "../src/modules/admin/lib/changelog-sources";

const root = process.cwd();
const entries = changelogFromRepo(root);
writeFileSync(join(root, CHANGELOG_GENERATED_PATH), `${JSON.stringify(entries, null, 2)}\n`);
console.log(`Changelog: ${entries.length} versions (${entries[0]?.version ?? "none"} newest)`);
