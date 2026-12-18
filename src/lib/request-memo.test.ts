import { describe, expect, it, vi } from "vitest";

import { requestCache, withRequestMemo } from "@/src/lib/request-memo";

describe("requestCache", () => {
  it("runs once per argument inside one request memo", async () => {
    const load = vi.fn(async (id: string) => `row ${id}`);
    const cached = requestCache(load);
    await withRequestMemo(async () => {
      expect(await cached("a")).toBe("row a");
      expect(await cached("a")).toBe("row a");
      expect(await cached("b")).toBe("row b");
      await Promise.all([cached("a"), cached("b")]);
    });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps separate requests apart", async () => {
    const load = vi.fn(async () => Math.random());
    const cached = requestCache(load);
    const first = await withRequestMemo(() => cached());
    const second = await withRequestMemo(() => cached());
    expect(load).toHaveBeenCalledTimes(2);
    expect(first).not.toBe(second);
  });

  it("remembers nothing outside a request memo", async () => {
    const load = vi.fn(async () => 1);
    const cached = requestCache(load);
    await cached();
    await cached();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
