import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveSessionCookieSecure } from "@/src/modules/auth/lib/session-cookie-secure";

describe("resolveSessionCookieSecure", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("honors AUTH_COOKIE_SECURE=false for HTTP LAN production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "http://10.1.1.40:3002");
    vi.stubEnv("AUTH_COOKIE_SECURE", "false");
    expect(resolveSessionCookieSecure()).toBe(false);
  });

  it("defaults to insecure when APP_BASE_URL is http", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_COOKIE_SECURE", undefined);
    vi.stubEnv("APP_BASE_URL", "http://10.1.1.40:3002");
    expect(resolveSessionCookieSecure()).toBe(false);
  });

  it("defaults to secure when APP_BASE_URL is https", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_COOKIE_SECURE", undefined);
    vi.stubEnv("APP_BASE_URL", "https://connect.example.com");
    expect(resolveSessionCookieSecure()).toBe(true);
  });
});
