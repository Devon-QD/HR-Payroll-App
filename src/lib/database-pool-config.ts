/**
 * Connection-pool and interactive-transaction sizing, read from env so each
 * deployment can size the pool to its process count and Postgres
 * `max_connections` (processes × DATABASE_POOL_MAX must stay below it).
 */
export type DatabasePoolConfig = {
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
};

export type DatabaseTransactionOptions = {
  maxWait: number;
  timeout: number;
};

export const DEFAULT_DATABASE_POOL_MAX = 10;
export const DEFAULT_DATABASE_POOL_IDLE_TIMEOUT_MS = 30_000;
export const DEFAULT_DATABASE_POOL_CONNECTION_TIMEOUT_MS = 15_000;
export const DEFAULT_DATABASE_TX_MAX_WAIT_MS = 10_000;
export const DEFAULT_DATABASE_TX_TIMEOUT_MS = 30_000;

type Env = Record<string, string | undefined>;

function positiveInt(
  raw: string | undefined,
  fallback: number,
  { min = 1, max = Number.MAX_SAFE_INTEGER }: { min?: number; max?: number } = {},
): number {
  if (raw == null || raw.trim() === "") {
    return fallback;
  }

  const value = Number(raw.trim());

  if (!Number.isInteger(value) || value < min) {
    return fallback;
  }

  return Math.min(value, max);
}

export function resolveDatabasePoolConfig(env: Env = process.env): DatabasePoolConfig {
  return {
    max: positiveInt(env.DATABASE_POOL_MAX, DEFAULT_DATABASE_POOL_MAX, {
      max: 500,
    }),
    idleTimeoutMillis: positiveInt(
      env.DATABASE_POOL_IDLE_TIMEOUT_MS,
      DEFAULT_DATABASE_POOL_IDLE_TIMEOUT_MS,
    ),
    connectionTimeoutMillis: positiveInt(
      env.DATABASE_POOL_CONNECTION_TIMEOUT_MS,
      DEFAULT_DATABASE_POOL_CONNECTION_TIMEOUT_MS,
    ),
  };
}

export function resolveDatabaseTransactionOptions(
  env: Env = process.env,
): DatabaseTransactionOptions {
  return {
    maxWait: positiveInt(env.DATABASE_TX_MAX_WAIT_MS, DEFAULT_DATABASE_TX_MAX_WAIT_MS),
    timeout: positiveInt(env.DATABASE_TX_TIMEOUT_MS, DEFAULT_DATABASE_TX_TIMEOUT_MS),
  };
}
