import { describe, expect, it, vi } from "vitest";

import { withScheduledJobsLock } from "./scheduled-jobs-lock";

describe("withScheduledJobsLock", () => {
  it("runs the task and releases when the lock is acquired", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const task = vi.fn().mockResolvedValue("done");

    const result = await withScheduledJobsLock(task, async () => ({
      acquired: true,
      release,
    }));

    expect(result).toEqual({ ran: true, value: "done" });
    expect(task).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("skips the task when another process holds the lock", async () => {
    const release = vi.fn().mockResolvedValue(undefined);
    const task = vi.fn();

    const result = await withScheduledJobsLock(task, async () => ({
      acquired: false,
      release,
    }));

    expect(result).toEqual({ ran: false });
    expect(task).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("releases the lock when the task fails", async () => {
    const release = vi.fn().mockResolvedValue(undefined);

    await expect(
      withScheduledJobsLock(
        async () => {
          throw new Error("job crashed");
        },
        async () => ({ acquired: true, release }),
      ),
    ).rejects.toThrow("job crashed");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("lets only one of two concurrent runners execute", async () => {
    let held = false;
    const acquire = async () => {
      const acquired = !held;
      if (acquired) {
        held = true;
      }
      return {
        acquired,
        release: async () => {
          if (acquired) {
            held = false;
          }
        },
      };
    };
    let runs = 0;
    const task = async () => {
      runs += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
    };

    const results = await Promise.all([
      withScheduledJobsLock(task, acquire),
      withScheduledJobsLock(task, acquire),
    ]);

    expect(runs).toBe(1);
    expect(results.filter((result) => result.ran)).toHaveLength(1);
  });
});
