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

const forward = (req, res) => {
  const headers = {
    ...req.headers,
    "x-forwarded-proto": "https",
    "x-forwarded-host": req.headers.host ?? "",
    "x-forwarded-for": [req.headers["x-forwarded-for"], req.socket.remoteAddress].filter(Boolean).join(", "),
  };
  const upstream = http.request(
    { agent, hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers },
    (up) => {
      const out = { ...up.headers };
      if (hsts) out["strict-transport-security"] = "max-age=31536000";
      res.writeHead(up.statusCode ?? 502, out);
      up.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("The application is starting or unavailable. Try again in a moment.");
  });
  req.pipe(upstream);
};

https
  .createServer(
    { key: fs.readFileSync(`${certDir}/server.key`), cert: fs.readFileSync(`${certDir}/server.crt`), minVersion: "TLSv1.2" },
    forward,
  )
  .listen(httpsPort, () => console.log(`edge proxy https :${httpsPort} → ${target.href} (public ${origin})`));

http
  .createServer((req, res) => {
    res.writeHead(308, { location: `${origin}${req.url ?? "/"}` });
    res.end();
  })
  .listen(httpPort);
