import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Migration files must be SQL only: tool output captured by accident (for
 * example "Loaded Prisma config from prisma.config.ts.") breaks the deploy.
 */
const MIGRATIONS = path.resolve(__dirname, "../../prisma/migrations");
const TOOL_OUTPUT = /^(Loaded Prisma config|Prisma schema loaded|Datasource "|npm (notice|warn)|Environment variables loaded)/m;

describe("prisma migrations", () => {
  it("contain no captured tool output", () => {
    for (const dir of readdirSync(MIGRATIONS, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const sql = readFileSync(path.join(MIGRATIONS, dir.name, "migration.sql"), "utf8");
      expect(TOOL_OUTPUT.test(sql), dir.name).toBe(false);
    }
  });
});
