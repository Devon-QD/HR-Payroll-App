import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
    ],
  },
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
