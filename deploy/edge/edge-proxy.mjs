// Minimal TLS edge proxy (Node core only, no third-party image or package).
// HTTPS on $HTTPS_PORT (default 8443) → the app at $UPSTREAM.
// HTTP on $HTTP_PORT (default 8080) → 308 redirect to the HTTPS address.
// Used by staging (deploy/staging) and the production HTTPS cut-over (deploy/tls).
import fs from "node:fs";
import http from "node:http";
import https from "node:https";

const target = new URL(process.env.UPSTREAM ?? "http://app:3000");
const publicHost = process.env.PUBLIC_HOST ?? "localhost";
const publicPort = process.env.PUBLIC_HTTPS_PORT ?? "443";
const httpsPort = Number(process.env.HTTPS_PORT ?? 8443);
const httpPort = Number(process.env.HTTP_PORT ?? 8080);
const certDir = process.env.CERT_DIR ?? "/certs";
const hsts = process.env.ENABLE_HSTS === "true";
const origin = `https://${publicHost}${publicPort === "443" ? "" : `:${publicPort}`}`;

const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });

// One line per connection problem, so a browser "too many retries" or
// "connection reset" can be traced to its cause. No request bodies, query
// strings or headers are logged: only method, path and the error code.
const log = (...parts) => console.log(new Date().toISOString(), ...parts);
const pathOf = (url) => String(url ?? "").split("?")[0];

// Hop-by-hop headers describe one connection only and must not be passed
// through (RFC 9110 §7.6.1). Forwarding the app's "Connection"/"Keep-Alive"
// told browsers the wrong idle timeout for *this* proxy.
const HOP_BY_HOP = new Set([
  "connection", "keep-alive", "proxy-connection", "transfer-encoding",
  "te", "trailer", "upgrade", "proxy-authenticate", "proxy-authorization",
]);
const stripHopByHop = (headers) => {
  const listed = String(headers.connection ?? "")
    .split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  const out = {};
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (!HOP_BY_HOP.has(key) && !listed.includes(key)) out[name] = value;
  }
  return out;
};

// A pooled upstream socket can be closed by the app at the moment we reuse it
// (ECONNRESET/EPIPE before any response). GET/HEAD carry no body, so retry
// those once on a fresh connection instead of failing the browser's request.
const RETRYABLE = new Set(["ECONNRESET", "EPIPE", "ECONNREFUSED"]);

const forward = (req, res) => {
  const headers = {
    ...stripHopByHop(req.headers),
    "x-forwarded-proto": "https",
    "x-forwarded-host": req.headers.host ?? "",
    // This proxy is the first hop: the socket address is the only client
    // address it can vouch for. A header the browser sent is dropped, or
    // anyone could forge the address the sign-in limit and audit log record.
    "x-forwarded-for": req.socket.remoteAddress ?? "",
    "x-real-ip": req.socket.remoteAddress ?? "",
  };
  const idempotent = req.method === "GET" || req.method === "HEAD";
  // The request to the app that is in flight for this browser request.
  let current = null;

  const attempt = (retry) => {
    const upstream = http.request(
      { agent: retry ? false : agent, hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers },
      (up) => {
        const out = stripHopByHop(up.headers);
        if (hsts) out["strict-transport-security"] = "max-age=31536000";
        res.writeHead(up.statusCode ?? 502, out);
        up.pipe(res);
        up.on("error", (error) => {
          log("upstream-stream-error", req.method, pathOf(req.url), error.code ?? error.message);
          res.destroy();
        });
      },
    );
    current = upstream;
    upstream.on("error", (error) => {
      // We cancelled it ourselves because the browser went away.
      if (res.destroyed && !res.headersSent && error.code === "ECONNRESET") return;
      if (res.writableEnded && error.code === "ECONNRESET") return;
      log("upstream-error", req.method, pathOf(req.url), error.code ?? error.message, retry ? "after-retry" : "first-try", res.headersSent ? "headers-sent" : "no-headers");
      if (!retry && idempotent && !res.headersSent && RETRYABLE.has(error.code)) {
        attempt(true);
        return;
      }
      if (!res.headersSent) {
        res.writeHead(502, { "content-type": "text/plain" });
        res.end("The application is starting or unavailable. Try again in a moment.");
      } else {
        res.destroy();
      }
    });
    if (idempotent) upstream.end();
    else req.pipe(upstream);
  };
  // Background polls (/api/…) are cut off on every page change, so only
  // page and action requests are worth a line here.
  res.on("close", () => {
    if (res.writableFinished) return;
    // The browser cancelled (navigated away, prefetch dropped). Cancel the
    // request to the app too: otherwise its unread answer keeps the pooled
    // app connection busy until the app times it out (~5 s), and once all
    // pooled connections are stuck like that every new request waits.
    if (current && !current.destroyed) current.destroy();
    if (!pathOf(req.url).startsWith("/api/")) {
      log("response-not-finished", req.method, pathOf(req.url), res.headersSent ? "headers-sent" : "no-headers");
    }
  });
  attempt(false);
};

const server = https.createServer(
  { key: fs.readFileSync(`${certDir}/server.key`), cert: fs.readFileSync(`${certDir}/server.crt`), minVersion: "TLSv1.2" },
  forward,
);
// Node's default idle timeout (5 s) collides with the app's 2.5–5 s live
// polling: browsers reuse a connection just as we close it, retry, and fail
// with ERR_TOO_MANY_RETRIES. Keep idle *browser* connections for 65 s.
// The app keeps Node's default (5 s) on its side: raising it above the 60 s
// headers timeout stalled reused connections (tested 2 Dec 2026); stale
// upstream sockets are covered by the single GET/HEAD retry above.
// TLS failures (e.g. a browser that does not trust the certificate yet) are
// logged once by tlsClientError; clientError covers malformed HTTP.
server.on("clientError", (error, socket) => {
  if (error.code !== "ECONNRESET" && !String(error.code ?? "").startsWith("ERR_SSL")) {
    log("client-error", error.code ?? error.message);
  }
  socket.destroy();
});
server.on("tlsClientError", (error) => log("tls-client-error", error.code ?? error.message));
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.listen(httpsPort, () => console.log(`edge proxy https :${httpsPort} → ${target.href} (public ${origin})`));

http
  .createServer((req, res) => {
    res.writeHead(308, { location: `${origin}${req.url ?? "/"}` });
    res.end();
  })
  .listen(httpPort);
