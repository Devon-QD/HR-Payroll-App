/**
 * Writes deploy/removed-files.txt: app files that were in an earlier version
 * and have since been deleted. The Dockerfile removes them before building.
 *
 * Why: Portainer copies a new version over the old folder and leaves deleted
 * files behind. A leftover can break the build (v0.114.0) or keep a deleted
 * page or download working. Run by `npm run changelog`, so every release has it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const LIST = "deploy/removed-files.txt";
// Not prisma/: the database remembers which migrations ran. Not generated/: rebuilt in the image.
const APP_FILE = /^(?:(?:app|src|components|lib|hooks|public)\/.+|[^/]+\.tsx?)$/;

const git = (...args) =>
  execFileSync("git", ["-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n");

const before = existsSync(LIST) ? readFileSync(LIST, "utf8").split("\n") : [];
const removed = [
  ...before,
  ...git("log", "--no-renames", "--diff-filter=D", "--name-only", "--format="),
  ...git("diff", "--no-renames", "--diff-filter=D", "--name-only", "HEAD"),
];
const list = [...new Set(removed)].filter((file) => APP_FILE.test(file) && !existsSync(file)).sort();
writeFileSync(LIST, `${list.join("\n")}\n`);
console.log(`Removed files: ${list.length} listed in ${LIST}`);
