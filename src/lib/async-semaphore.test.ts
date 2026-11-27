import { describe, expect, it } from "vitest";

import { AsyncSemaphore } from "./async-semaphore";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("AsyncSemaphore", () => {
  it("never runs more than the limit at once", async () => {
    const semaphore = new AsyncSemaphore(2);
    let running = 0;
    let peak = 0;

    await Promise.all(
      Array.from({ length: 8 }, () =>
        semaphore.run(async () => {
          running += 1;
          peak = Math.max(peak, running);
          await new Promise((resolve) => setTimeout(resolve, 5));
          running -= 1;
        }),
      ),
    );

    expect(peak).toBe(2);
    expect(semaphore.activeCount).toBe(0);
    expect(semaphore.waitingCount).toBe(0);
  });

  it("serves waiters in FIFO order", async () => {
    const semaphore = new AsyncSemaphore(1);
    const gate = deferred();
    const order: number[] = [];

    const first = semaphore.run(async () => {
      await gate.promise;
      order.push(0);
    });
    const rest = [1, 2, 3].map((n) =>
      semaphore.run(async () => {
        order.push(n);
      }),
    );

    expect(semaphore.waitingCount).toBe(3);
    gate.resolve();
    await Promise.all([first, ...rest]);
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it("releases the slot when the task throws", async () => {
    const semaphore = new AsyncSemaphore(1);
    await expect(
      semaphore.run(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(semaphore.activeCount).toBe(0);
    await expect(semaphore.run(async () => "ok")).resolves.toBe("ok");
  });

  it("ignores double release", async () => {
    const semaphore = new AsyncSemaphore(1);
    const release = await semaphore.acquire();
    release();
    release();
    expect(semaphore.activeCount).toBe(0);
  });

  it("rejects invalid limits", () => {
    expect(() => new AsyncSemaphore(0)).toThrow();
  });
});
