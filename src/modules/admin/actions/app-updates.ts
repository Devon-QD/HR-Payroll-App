"use server";

import { appConfig } from "@/src/config/app.config";
import { checkForNewVersion, type UpdateCheck } from "@/src/modules/admin/lib/app-updates";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 5 * 1024 * 1024;

/** Reads a public file on GitHub. Nothing about this install is sent. */
async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const body = await response.text();
  if (body.length > MAX_BYTES) throw new Error("Unexpectedly large answer");
  return JSON.parse(body);
}

/** Settings → Updates → Check for updates. Looks only; installs nothing. */
export async function checkForUpdates(): Promise<UpdateCheck> {
  const actor = await requireActor("administration.view");
  if (!actor.ok) return { status: "unknown", message: actor.message };
  return checkForNewVersion(appConfig.version, fetchJson);
}
