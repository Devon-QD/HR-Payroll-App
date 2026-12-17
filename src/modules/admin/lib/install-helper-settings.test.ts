import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Settings → Updates → Install on a new organisation's install: the helper
// rebuilds the stack with docker-compose.install.yml, so it needs every
// setting that file uses, or the rebuilt app would lose one.
const COMPOSE = readFileSync(resolve(process.cwd(), "docker-compose.install.yml"), "utf8");

function helperEnvironment(): Set<string> {
  const helper = COMPOSE.split(/^  helper:$/m)[1]?.split(/^  [a-z]+:$/m)[0] ?? "";
  const env = helper.split(/^    environment:$/m)[1]?.split(/^    [a-z_]+:/m)[0] ?? "";
  return new Set([...env.matchAll(/^      ([A-Z_][A-Z0-9_]*):/gm)].map((m) => m[1]));
}

describe("install helper settings", () => {
  it("passes every setting the install stack uses to the helper", () => {
    const used = new Set([...COMPOSE.matchAll(/\$\{([A-Z_][A-Z0-9_]*)/g)].map((m) => m[1]));
    const passed = helperEnvironment();
    expect(passed.size).toBeGreaterThan(10);
    expect([...used].filter((name) => !passed.has(name))).toEqual([]);
  });
});
