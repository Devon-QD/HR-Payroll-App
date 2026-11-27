import pg from "pg";

/**
 * Cluster-wide single-runner guard for scheduled jobs. Uses a Postgres
 * session advisory lock on a dedicated connection (not the Prisma pool), so
 * the lock lives exactly as long as the pass and is released automatically
 * if the process dies. Lets several app processes enable the in-app scheduler,
 * or overlap with cron `npm run jobs:run`, without running jobs twice.
 */
export const SCHEDULED_JOBS_LOCK_KEY = "qnxus:scheduled-jobs";

export type ScheduledJobsLock = {
  acquired: boolean;
  release: () => Promise<void>;
};

export type AcquireScheduledJobsLock = () => Promise<ScheduledJobsLock>;

export const acquirePostgresScheduledJobsLock: AcquireScheduledJobsLock =
  async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not configured.");
    }

    const client = new pg.Client({ connectionString });
    await client.connect();

    try {
      const result = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
        [SCHEDULED_JOBS_LOCK_KEY],
      );
      const acquired = result.rows[0]?.locked === true;

      return {
        acquired,
        release: async () => {
          try {
            if (acquired) {
              await client.query(
                "SELECT pg_advisory_unlock(hashtextextended($1, 0))",
                [SCHEDULED_JOBS_LOCK_KEY],
              );
            }
          } finally {
            await client.end();
          }
        },
      };
    } catch (error) {
      await client.end().catch(() => undefined);
      throw error;
    }
  };

/** Runs `task` only if no other process holds the scheduled-jobs lock. */
export async function withScheduledJobsLock<T>(
  task: () => Promise<T>,
  acquire: AcquireScheduledJobsLock = acquirePostgresScheduledJobsLock,
): Promise<{ ran: true; value: T } | { ran: false }> {
  const lock = await acquire();

  if (!lock.acquired) {
    await lock.release();
    return { ran: false };
  }

  try {
    return { ran: true, value: await task() };
  } finally {
    await lock.release();
  }
}
