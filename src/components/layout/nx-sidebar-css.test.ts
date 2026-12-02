import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Base UI's useRender writes boolean state as a bare attribute
 * (`data-active=""`), never `data-active="true"`. A selector on the value
 * silently never matches, which is how the selected nav item lost its
 * styling before the Fluent refresh.
 */
describe("nx-sidebar.css", () => {
  it("matches the active nav item on the attribute's presence", () => {
    const css = readFileSync(path.resolve(__dirname, "nx-sidebar.css"), "utf8");
    expect(css).not.toContain('[data-active="true"]');
    expect(css).toContain('[data-slot="sidebar-menu-button"][data-active] {');
  });
});
