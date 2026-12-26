import { randomBytes } from "node:crypto";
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

/** A one-word Word file: the first real one is the slowest scan (2.9 s, measured 2026-12-26; a photo or PDF is quick). */
const WARM_UP_WORD_FILE =
  "UEsDBBQAAAAIAFuYml0G8pnQggAAAKEAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbCWOSQ7CMAxFrxJlTx1YsEBJuqDcgAtYkTuITEoMKrcnoUv7/e9nPe7Biw+VuqVo5HlQcrT6+c1URSOxGrky5xtAdSsFrEPKFBuZUwnIbSwLZHQvXAguSl3BpcgU+cT9hrR6ohnfnsVjb+vD0upS3I9cVxmJOfvNITcMnYLV8H/C/gBQSwMEFAAAAAgAW5iaXXRoaQuCAAAArgAAABEAAAB3b3JkL2RvY3VtZW50LnhtbEXOMQ7DIAwF0KtE7I1phw4RIcfoTIEmSDFGhoT29g3p0OVZX1+2rKY3rt3uOQeKo7j2Ukxa1cGR3dDH0h11zEMdxVJKGgCyXTya3FPy8ehexGjKEXmGSuwSk/U5hzjjCjcp74AmRNFOPsl92kwNbhT9MIyXLSloocmn6fS3AP9n9BdQSwMEFAAAAAgAW5iaXdeoTRq+AQAAdgIAABUAAAB3b3JkL21lZGlhL2ltYWdlMS5qcGf7f+P/AwYBLzdPNwZGRgYGRiBk+H+bwZlBWkhEXERQWlxMXE5GWkHDSVtDVVUj0MrWwCkhNDUlPjQ2OqtiZmNW4YTi6NjWrW0T5i1evXZ1esOek7uWHZ+5YvUSkCGMMnJyGsoaftrafkvyYvOWkAz+H2AQ5GAQYBBgZlRiYBJkZBZk/H+EQR7oTlZGMGCAAkYmZhZWNnYOTi5uoIKtAgxMjMzMTCzMrKwsLEDZWqA8A4sgq5CioSObcGAiu1KhiFHjxIUcyk4bD4oGXfygYpxU1MTJJSYuISmlqqauoallYmpmbmFp5ezi6ubu4ekVHBIaFh4RGZWckpqWnpGZVVxSWlZeUVnV3NLa1t7R2TVp8pSp06bPmDlr0eIlS5ctX7Fy1abNW7Zu275j565Dh48cPXb8xMlTly5fuXrt+o2btx4+evzk6bPnL16++vjp85ev377/+PkL5C9GBmZGGMDqL0Ggv5hYWJhZ2EH+YmQqBykQZGFVNGQTcgxkTywUVjJq5BBxmrhw40FOZeOgD6JJRRe5xFRMHqp+BHkN7DPiPNZEls/gHkP46xYDDzMjMPKYBRnsGV6uWNTF8P8mAFBLAQIUAxQAAAAIAFuYml0G8pnQggAAAKEAAAATAAAAAAAAAAAAAACAAQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQDFAAAAAgAW5iaXXRoaQuCAAAArgAAABEAAAAAAAAAAAAAAIABswAAAHdvcmQvZG9jdW1lbnQueG1sUEsBAhQDFAAAAAgAW5iaXdeoTRq+AQAAdgIAABUAAAAAAAAAAAAAAIABZAEAAHdvcmQvbWVkaWEvaW1hZ2UxLmpwZ1BLBQYAAAAAAwADAMMAAABVAwAAAAA=";

/**
 * Random data makes the scanner walk most of its list, and makes each file new
 * to it: it remembers files it has seen and would skip them.
 */
const warmUpFiles = () => [
  Buffer.concat([Buffer.from(WARM_UP_WORD_FILE, "base64"), randomBytes(16)]),
  Buffer.concat([Buffer.from("%PDF-1.4\n"), randomBytes(1024 * 1024), Buffer.from("\n%%EOF\n")]),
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
      for (const file of warmUpFiles()) await scanBytes(file, config);
      warmUntil = Date.now() + WARM_FOR_MS;
    } catch (error) {
      console.warn("[virus-scan] warm-up:", error instanceof Error ? error.message : error);
    } finally {
      warming = null;
    }
  })();
  return warming;
}
