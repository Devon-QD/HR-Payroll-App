import { createServer, type Server } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { parseClamdReply, scanBytes, scannerConfig, UploadBlockedError, warmScanner } from "@/src/lib/virus-scan";

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

/** A fake clamd: reassembles the INSTREAM chunks and answers by content. */
function fakeClamd(): Promise<number> {
  return new Promise((resolve) => {
    server = createServer((socket) => {
      let buffer = Buffer.alloc(0);
      socket.on("data", (data) => {
        buffer = Buffer.concat([buffer, data]);
        const header = "zINSTREAM\0";
        if (buffer.length < header.length) return;
        let offset = header.length;
        const parts: Buffer[] = [];
        while (offset + 4 <= buffer.length) {
          const size = buffer.readUInt32BE(offset);
          if (size === 0) {
            const body = Buffer.concat(parts).toString("utf8");
            socket.end(body.includes("EICAR") ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0");
            return;
          }
          if (offset + 4 + size > buffer.length) return;
          parts.push(buffer.subarray(offset + 4, offset + 4 + size));
          offset += 4 + size;
        }
      });
    }).listen(0, "127.0.0.1", () => {
      const address = server!.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

describe("virus scanning", () => {
  it("is off unless CLAMAV_HOST is set", async () => {
    expect(scannerConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(await scanBytes(new Uint8Array([1, 2, 3]), null)).toEqual({ status: "skipped" });
  });

  it("reads clamd's replies", () => {
    expect(parseClamdReply("stream: OK\0")).toEqual({ status: "clean" });
    expect(parseClamdReply("stream: Win.Test.EICAR_HDB-1 FOUND\0")).toEqual({ status: "infected", signature: "Win.Test.EICAR_HDB-1" });
    expect(() => parseClamdReply("INSTREAM size limit exceeded. ERROR\0")).toThrow(UploadBlockedError);
  });

  it("streams a file in chunks and gets clean or infected back", async () => {
    const port = await fakeClamd();
    const config = { host: "127.0.0.1", port, timeoutMs: 5000 };
    expect(await scanBytes(new Uint8Array(200_000).fill(65), config)).toEqual({ status: "clean" });
    expect(await scanBytes(new TextEncoder().encode("X5O!P%@AP EICAR test"), config)).toEqual({
      status: "infected",
      signature: "Eicar-Test-Signature",
    });
  });

  it("fails closed when the scanner can't be reached", async () => {
    await expect(scanBytes(new Uint8Array([1]), { host: "127.0.0.1", port: 1, timeoutMs: 2000 })).rejects.toThrow(UploadBlockedError);
  });

  it("wakes the scanner once, however many people ask, and never throws", async () => {
    // Nothing listening: the upload's own scan reports that, not the warm-up.
    await expect(warmScanner({ host: "127.0.0.1", port: 1, timeoutMs: 1000 })).resolves.toBeUndefined();

    const config = { host: "127.0.0.1", port: await fakeClamd(), timeoutMs: 5000 };
    let scans = 0;
    server!.on("connection", () => scans++);
    await Promise.all([warmScanner(config), warmScanner(config)]);
    expect(scans).toBe(2);
    await warmScanner(config);
    expect(scans).toBe(2);
    await warmScanner(config, Date.now() + 11 * 60_000);
    expect(scans).toBe(4);
  });
});
