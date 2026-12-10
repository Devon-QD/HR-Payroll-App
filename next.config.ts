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

function readCommitFromGitDir(gitDir: string): string | null {
  try {
    const head = readFileSync(`${gitDir}/HEAD`, "utf8").trim();
    if (/^[0-9a-f]{40}$/i.test(head)) {
      return head.slice(0, 7);
    }
    const ref = head.match(/^ref:\s*(\S+)$/)?.[1];
    if (!ref) {
      return null;
    }
    try {
      return readFileSync(`${gitDir}/${ref}`, "utf8").trim().slice(0, 7);
    } catch {
      const packed = readFileSync(`${gitDir}/packed-refs`, "utf8");
      const line = packed
        .split("\n")
        .find((entry) => entry.trim().endsWith(` ${ref}`));
      return line ? line.slice(0, 7) : null;
    }
  } catch {
    return null;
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

  // Read .git directly: works in Docker builds (Portainer Git stacks) where
  // only .git/HEAD and refs are in the build context and git isn't installed.
  const fromGitFiles = readCommitFromGitDir(".git");
  if (fromGitFiles) {
    return fromGitFiles;
  }

  try {
    return execSync("git rev-parse --short=7 HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return readReleaseTag() ?? "unknown";
  }
}

/**
 * Portainer Git stacks build from a checkout without `.git`, so the commit
 * can't be read. Each release commit carries `release.json` ({"tag": "vX.Y.Z"});
 * a tag identifies exactly one commit, so it stands in for the hash.
 */
function readReleaseTag(): string | null {
  try {
    const release = JSON.parse(readFileSync("./release.json", "utf8")) as { tag?: string };
    return release.tag?.trim() || null;
  } catch {
    return null;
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
  // Production Docker / Portainer image uses the traced standalone server.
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
  // Ensure Playwright (payslip PDF ZIP) is traced into the standalone output.
  outputFileTracingIncludes: {
    "/*": [
      "./node_modules/playwright/**/*",
      "./node_modules/playwright-core/**/*",
      // Employee photos are decoded / re-encoded with sharp (libvips).
      "./node_modules/sharp/**/*",
      "./node_modules/@img/**/*",
    ],
    // Account menu → What's new reads the release notes at request time.
    "/whats-new": ["./docs/releases/*.md"],
  },
  experimental: {
    // Build-time worker cap (Dockerfile ARG NEXT_BUILD_CPUS; 0/unset = Next default).
    ...(Number(process.env.NEXT_BUILD_CPUS) > 0 ? { cpus: Number(process.env.NEXT_BUILD_CPUS) } : {}),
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
