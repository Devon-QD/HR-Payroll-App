import { describe, expect, it } from "vitest";

import {
  DEFAULT_DATABASE_POOL_MAX,
  DEFAULT_DATABASE_TX_MAX_WAIT_MS,
  DEFAULT_DATABASE_TX_TIMEOUT_MS,
  resolveDatabasePoolConfig,
  resolveDatabaseTransactionOptions,
} from "./database-pool-config";

describe("resolveDatabasePoolConfig", () => {
  it("defaults to a pool of 10", () => {
    expect(resolveDatabasePoolConfig({}).max).toBe(DEFAULT_DATABASE_POOL_MAX);
  });

  it("reads DATABASE_POOL_MAX", () => {
    expect(resolveDatabasePoolConfig({ DATABASE_POOL_MAX: "25" }).max).toBe(25);
  });

  it("ignores invalid values", () => {
    expect(resolveDatabasePoolConfig({ DATABASE_POOL_MAX: "0" }).max).toBe(10);
    expect(resolveDatabasePoolConfig({ DATABASE_POOL_MAX: "abc" }).max).toBe(10);
    expect(resolveDatabasePoolConfig({ DATABASE_POOL_MAX: "2.5" }).max).toBe(10);
  });

  it("caps absurd pool sizes", () => {
    expect(resolveDatabasePoolConfig({ DATABASE_POOL_MAX: "99999" }).max).toBe(500);
  });
});

describe("resolveDatabaseTransactionOptions", () => {
  it("uses defaults", () => {
    expect(resolveDatabaseTransactionOptions({})).toEqual({
      maxWait: DEFAULT_DATABASE_TX_MAX_WAIT_MS,
      timeout: DEFAULT_DATABASE_TX_TIMEOUT_MS,
    });
  });

  it("reads overrides", () => {
    expect(
      resolveDatabaseTransactionOptions({
        DATABASE_TX_MAX_WAIT_MS: "4000",
        DATABASE_TX_TIMEOUT_MS: "60000",
      }),
    ).toEqual({ maxWait: 4000, timeout: 60000 });
  });
});
