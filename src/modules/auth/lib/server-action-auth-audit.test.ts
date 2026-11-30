import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  SERVER_ACTION_AUTH_ALLOWLIST,
  SERVER_ACTION_AUTH_HELPERS,
} from "@/src/modules/auth/lib/server-action-auth-policy";

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const ACTIONS_ROOT = path.join(REPO_ROOT, "src");

function walkActionFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === "actions") {
        collectTsFiles(full, out);
      } else if (entry !== "node_modules" && entry !== ".next") {
        walkActionFiles(full, out);
      }
    }
  }
  return out;
}

function collectTsFiles(dir: string, out: string[]) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      collectTsFiles(full, out);
      continue;
    }
    if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      out.push(full);
    }
  }
}

function toRepoRelative(absolute: string): string {
  return path.relative(REPO_ROOT, absolute).split(path.sep).join("/");
}

function usesAuthHelper(source: string): boolean {
  return SERVER_ACTION_AUTH_HELPERS.some((helper) => {
    const pattern = new RegExp(`\\b${helper}\\b`);
    return pattern.test(source);
  });
}

function isUseServerModule(source: string): boolean {
  return (
    source.includes('"use server"') || source.includes("'use server'")
  );
}

describe("server action auth audit", () => {
  it("requires every action module to call a session helper (or be allowlisted)", () => {
    const files = walkActionFiles(ACTIONS_ROOT).map(toRepoRelative);
    expect(files.length).toBeGreaterThan(20);

    const allowlist = new Set<string>(SERVER_ACTION_AUTH_ALLOWLIST);
    const missing: string[] = [];

    for (const relative of files) {
      if (allowlist.has(relative)) {
        continue;
      }

      const source = readFileSync(path.join(REPO_ROOT, relative), "utf8");
      if (!isUseServerModule(source)) {
        continue;
      }

      if (!usesAuthHelper(source)) {
        missing.push(relative);
      }
    }

    expect(missing).toEqual([]);
  });

  it("keeps the public-action allowlist tiny and existing", () => {
    for (const relative of SERVER_ACTION_AUTH_ALLOWLIST) {
      const absolute = path.join(REPO_ROOT, relative);
      expect(() => statSync(absolute)).not.toThrow();
      const source = readFileSync(absolute, "utf8");
      expect(isUseServerModule(source)).toBe(true);
    }

    expect([...SERVER_ACTION_AUTH_ALLOWLIST].sort()).toEqual([
      "src/modules/auth/actions/login.ts",
      "src/modules/auth/actions/password-links.ts",
    ]);
  });
});
