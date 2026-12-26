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

const text = (value: string) => new TextEncoder().encode(value);

/** The smallest file of each kind people upload, so each kind's rules are read. */
const WARM_UP_FILES = [
  text("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"),
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Uint8Array.from([0x50, 0x4b, 0x05, 0x06, ...new Array<number>(18).fill(0)]), // an empty zip: Word and Excel files are zips
];
const WARM_FOR_MS = 10 * 60_000;

let warmUntil = 0;
let warming: Promise<void> | null = null;

/**
 * Wakes the scanner before a file arrives. Its virus list is close to 1 GB and
 * the server moves it to disk after a quiet spell, so the first scan waits for
 * it to be read back; starting while the person still fills in the form hides
 * most of that wait. Safe to call often, never throws, and the upload is still
 * scanned as usual.
 */
export function warmScanner(config = scannerConfig(), now = Date.now()): Promise<void> {
  if (!config || now < warmUntil) return Promise.resolve();
  warming ??= (async () => {
    try {
      for (const file of WARM_UP_FILES) await scanBytes(file, config);
      warmUntil = Date.now() + WARM_FOR_MS;
    } catch (error) {
      console.warn("[virus-scan] warm-up:", error instanceof Error ? error.message : error);
    } finally {
      warming = null;
    }
  })();
  return warming;
}
