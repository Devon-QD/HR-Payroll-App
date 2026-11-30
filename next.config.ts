import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

/**
 * Build stamp baked into every build so you can tell which build a browser is
 * running (sidebar, login page, /api/health). The version comes from
 * package.json; the commit from the CI/Portainer env, else `git` in the
 * checkout being built.
 */
function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync("./package.json", "utf8")) as {
      version?: string;
    };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function resolveBuildCommit(): string {
  const fromEnv = [
    process.env.APP_BUILD_COMMIT,
    process.env.SOURCE_COMMIT,
    process.env.GIT_COMMIT,
    process.env.GITHUB_SHA,
  ].find((value) => value && value.trim());

  if (fromEnv) {
    return fromEnv.trim().slice(0, 7);
  }

  try {
    return execSync("git rev-parse --short=7 HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

const buildVersion = readPackageVersion();
const buildCommit = resolveBuildCommit();
const buildTime = new Date().toISOString();

const isDev = process.env.NODE_ENV !== "production";

/**
 * Baseline browser hardening for every response. Inline scripts/styles stay
 * allowed for the theme bootstrap and org branding <style>; everything else
 * is same-origin only. Same-origin framing is kept for in-app PDF previews.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "frame-src 'self' blob:",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // HSTS only when served over HTTPS (set ENABLE_HSTS=true behind TLS).
  ...(process.env.ENABLE_HSTS === "true"
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: buildVersion,
    NEXT_PUBLIC_BUILD_COMMIT: buildCommit,
    NEXT_PUBLIC_BUILD_TIME: buildTime,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Production image copies `.next/standalone` (see deploy Dockerfile).
  output: "standalone",
  // LAN / alternate-host access in `next dev` (HMR + /_next/*).
  // Include 127.0.0.1 — browsers often use it instead of "localhost", and
  // Next blocks cross-origin dev assets unless listed here.
  allowedDevOrigins: ["10.1.5.37", "127.0.0.1"],
  // Dev-only Next.js badge (Compiling / Rendering) — hide so it does not look
  // like the app is stuck working when idle. Errors still surface.
  devIndicators: false,
  // Keep ExcelJS out of the Turbopack route bundle — faster first XLSX download in dev.
  serverExternalPackages: ["exceljs", "mammoth", "playwright", "playwright-core"],
  experimental: {
    serverActions: {
      // Bulk Word JD import plus 15 MB attachment cap with multipart headroom.
      bodySizeLimit: "32mb",
    },
  },
  async redirects() {
    return [
      {
        source: "/leave",
        destination: "/people/leave",
        permanent: true,
      },
      {
        source: "/leave/:path*",
        destination: "/people/leave/:path*",
        permanent: true,
      },
      {
        source: "/payroll/reports",
        destination: "/reports",
        permanent: true,
      },
      {
        source: "/payroll/reports/:path*",
        destination: "/reports/payroll/:path*",
        permanent: true,
      },
      {
        source: "/people/employees/:id/credentials/new",
        destination: "/people/employees/:id/documents",
        permanent: true,
      },
      {
        source: "/me/qualifications",
        destination: "/me/documents",
        permanent: true,
      },
      {
        source: "/me/qualifications/:path*",
        destination: "/me/documents",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
