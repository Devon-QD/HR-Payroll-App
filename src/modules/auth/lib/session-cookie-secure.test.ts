import { afterEach, describe, expect, it } from "vitest";

import { resolveSessionCookieSecure } from "@/src/modules/auth/lib/session-cookie-secure";

describe("resolveSessionCookieSecure", () => {
  const previous = {
    AUTH_COOKIE_SECURE: process.env.AUTH_COOKIE_SECURE,
    APP_BASE_URL: process.env.APP_BASE_URL,
    NODE_ENV: process.env.NODE_ENV,
  };

  afterEach(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it("honors AUTH_COOKIE_SECURE=false for HTTP LAN production", () => {
    process.env.NODE_ENV = "production";
    process.env.APP_BASE_URL = "http://10.1.1.40:3002";
    process.env.AUTH_COOKIE_SECURE = "false";
    expect(resolveSessionCookieSecure()).toBe(false);
  });

  it("defaults to insecure when APP_BASE_URL is http", () => {
    process.env.NODE_ENV = "production";
    delete process.env.AUTH_COOKIE_SECURE;
    process.env.APP_BASE_URL = "http://10.1.1.40:3002";
    expect(resolveSessionCookieSecure()).toBe(false);
  });

  it("defaults to secure when APP_BASE_URL is https", () => {
    process.env.NODE_ENV = "production";
    delete process.env.AUTH_COOKIE_SECURE;
    process.env.APP_BASE_URL = "https://connect.example.com";
    expect(resolveSessionCookieSecure()).toBe(true);
  });
});
