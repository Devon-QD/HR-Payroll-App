import { NextResponse } from "next/server";

import { RESTORE_CHUNK_BYTES, RESTORE_UPLOAD_HEADER, chunkFits, isRestoreUploadId } from "@/src/modules/admin/lib/backup-restore";
import { appendRestoreChunk, newRestoreUploadId, restoreUploadSize } from "@/src/modules/admin/data/restore-uploads";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";

export const dynamic = "force-dynamic";

function refuse(status: number, message: string) {
  return NextResponse.json({ ok: false, message }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Settings → Backups → Restore: receives a backup bundle in pieces of at most
 * 8 MB (raw body). `?offset=0` without `upload` starts a new upload; later
 * pieces pass `upload=<id>&offset=<bytes so far>`. System administrators
 * only, with a recent two-step check. Nothing is restored here: the request
 * is made separately (requestRestore) once the whole file is up.
 */
export async function POST(request: Request) {
  if (request.headers.get(RESTORE_UPLOAD_HEADER) !== "1") return refuse(400, "Bad request.");
  const user = await getCurrentUser();
  const capabilities = await getUserCapabilities();
  if (!user?.isActive || !capabilities?.isSystemAdmin) return refuse(404, "Not found.");
  const mfa = await requireRecentMfa({ next: "/settings/backups" });
  if (!mfa.ok) return refuse(403, mfa.message);

  const params = new URL(request.url).searchParams;
  const offset = Number(params.get("offset"));
  const given = params.get("upload");
  const starting = given === null;
  if (!starting && !isRestoreUploadId(given)) return refuse(400, "Bad upload.");
  const id = starting ? newRestoreUploadId() : given;

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > RESTORE_CHUNK_BYTES) return refuse(413, "Piece too large.");
  const body = new Uint8Array(await request.arrayBuffer());

  const current = starting ? 0 : await restoreUploadSize(id);
  if (current === null) return refuse(404, "Upload not found. Start again.");
  if (!chunkFits(offset, current, body.byteLength)) {
    return refuse(409, `Expected the piece at ${current} bytes.`);
  }

  const received = await appendRestoreChunk(id, body, starting);
  return NextResponse.json({ ok: true, upload: id, received }, { headers: { "Cache-Control": "no-store" } });
}
