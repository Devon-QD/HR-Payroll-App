import { describe, expect, it, vi } from "vitest";

import { resetOnSuccess } from "./use-keep-values-form-action";

type State = { status: "idle" | "success" | "error"; message: string };
const idle: State = { status: "idle", message: "" };

describe("resetOnSuccess", () => {
  it("resets the form when the action succeeds", async () => {
    const form = { reset: vi.fn() };
    const run = resetOnSuccess(async () => ({ status: "success", message: "Saved" }) as State, () => form);
    await expect(run(idle, new FormData())).resolves.toEqual({ status: "success", message: "Saved" });
    expect(form.reset).toHaveBeenCalledTimes(1);
  });

  it("keeps what was typed when a field is refused", async () => {
    const form = { reset: vi.fn() };
    const run = resetOnSuccess(async () => ({ status: "error", message: "Check the date" }) as State, () => form);
    await run(idle, new FormData());
    expect(form.reset).not.toHaveBeenCalled();
  });

  it("resets before returning, so the following render re-applies controlled values", async () => {
    const order: string[] = [];
    const form = { reset: () => order.push("reset") };
    const run = resetOnSuccess(async () => ({ status: "success", message: "" }) as State, () => form);
    await run(idle, new FormData()).then(() => order.push("returned"));
    expect(order).toEqual(["reset", "returned"]);
  });

  it("passes the previous state and form data through", async () => {
    const action = vi.fn(async (prev: State, fd: FormData) => ({ status: "error", message: `${prev.message}:${fd.get("x")}` }) as State);
    const fd = new FormData();
    fd.set("x", "1");
    const result = await resetOnSuccess(action, () => null)({ status: "idle", message: "p" }, fd);
    expect(result.message).toBe("p:1");
  });

  it("does nothing when there is no form yet", async () => {
    const run = resetOnSuccess(async () => ({ status: "success", message: "" }) as State, () => null);
    await expect(run(idle, new FormData())).resolves.toMatchObject({ status: "success" });
  });
});
