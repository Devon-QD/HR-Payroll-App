import { Socket } from "node:net";

/**
 * Upload virus scanning through ClamAV's clamd (INSTREAM over TCP).
 *
 * Configured by CLAMAV_HOST (and CLAMAV_PORT, default 3310). When it is set,
 * every upload is scanned before it is written, and the scan FAILS CLOSED: a
 * scanner that doesn't answer stops the upload. When it isn't set (local
 * development, staging, which has no internet for virus definitions),
 * scanning is skipped.
 */

export type ScanResult = { status: "clean" } | { status: "infected"; signature: string } | { status: "skipped" };

export class UploadBlockedError extends Error {}

const CHUNK = 64 * 1024;

export function scannerConfig(env: NodeJS.ProcessEnv = process.env): { host: string; port: number; timeoutMs: number } | null {
  const host = env.CLAMAV_HOST?.trim();
  if (!host) return null;
  const port = Number(env.CLAMAV_PORT ?? 3310);
  return { host, port: Number.isInteger(port) && port > 0 ? port : 3310, timeoutMs: Number(env.CLAMAV_TIMEOUT_MS ?? 30_000) };
}

/** Parses clamd's reply, e.g. `stream: OK` or `stream: Eicar-Signature FOUND`. */
export function parseClamdReply(reply: string): ScanResult {
  const text = reply.replace(/\0/g, "").trim();
  if (/:\s*OK$/.test(text)) return { status: "clean" };
  const found = /:\s*(.+)\s+FOUND$/.exec(text);
  if (found) return { status: "infected", signature: found[1]!.trim() };
  throw new UploadBlockedError(`Virus scanner error: ${text.slice(0, 120) || "no reply"}`);
}

export async function scanBytes(
  bytes: Uint8Array,
  config = scannerConfig(),
): Promise<ScanResult> {
  if (!config) return { status: "skipped" };
  return new Promise<ScanResult>((resolve, reject) => {
    const socket = new Socket();
    let reply = "";
    let settled = false;
    const finish = (error: Error | null, result?: ScanResult) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(result!);
    };
    socket.setTimeout(config.timeoutMs, () => finish(new UploadBlockedError("Virus scanner timed out.")));
    socket.on("error", (error) => finish(new UploadBlockedError(`Virus scanner unavailable: ${error.message}`)));
    socket.on("data", (data) => {
      reply += data.toString("utf8");
      if (reply.includes("\0")) {
        try {
          finish(null, parseClamdReply(reply));
        } catch (error) {
          finish(error as Error);
        }
      }
    });
    socket.on("end", () => {
      if (!settled) {
        try {
          finish(null, parseClamdReply(reply));
        } catch (error) {
          finish(error as Error);
        }
      }
    });
    socket.connect(config.port, config.host, () => {
      socket.write("zINSTREAM\0");
      for (let offset = 0; offset < bytes.length; offset += CHUNK) {
        const chunk = bytes.subarray(offset, Math.min(offset + CHUNK, bytes.length));
        const size = Buffer.alloc(4);
        size.writeUInt32BE(chunk.length, 0);
        socket.write(size);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
  });
}

/** Throws a user-facing error unless the file is clean (or scanning is off). */
export async function assertCleanUpload(bytes: Uint8Array): Promise<void> {
  let result: ScanResult;
  try {
    result = await scanBytes(bytes);
  } catch (error) {
    console.error("[virus-scan]", error instanceof Error ? error.message : error);
    throw new Error("Uploads are paused because the virus scanner isn't answering. Try again in a few minutes.");
  }
  if (result.status === "infected") {
    console.warn("[virus-scan] blocked an upload:", result.signature);
    throw new Error("This file was blocked: the virus scanner found a threat in it. It was not saved.");
  }
}
