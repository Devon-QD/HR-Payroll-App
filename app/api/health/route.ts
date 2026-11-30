import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { appConfig } from "@/src/config/app.config";

/** Which build is serving — compare `commit` with the latest commit on GitHub. */
const build = {
  version: appConfig.version,
  commit: appConfig.buildCommit,
  builtAt: appConfig.buildTime || null,
};

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Liveness/readiness for Docker/Portainer healthchecks.
 * Public (see proxy.ts) — does not expose secrets or row data.
 */
export async function GET() {
  const started = Date.now();

  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      build,
      db: "up",
      uptimeMs: Math.round(process.uptime() * 1000),
      latencyMs: Date.now() - started,
    });
  } catch {
    return NextResponse.json(
      {
        status: "degraded",
        build,
        db: "down",
        uptimeMs: Math.round(process.uptime() * 1000),
        latencyMs: Date.now() - started,
      },
      { status: 503 },
    );
  }
}
