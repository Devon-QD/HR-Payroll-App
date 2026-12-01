// Minimal TLS edge proxy for staging (no third-party image needed).
// Listens on HTTPS :8443 and forwards to the app on the internal network,
// which has no route to the internet. Also redirects HTTP :8080 → HTTPS.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";

const target = new URL(process.env.UPSTREAM ?? "http://app:3000");
const publicHost = process.env.PUBLIC_HOST ?? "localhost";
const publicPort = process.env.PUBLIC_HTTPS_PORT ?? "8443";

const forward = (req, res) => {
  const headers = { ...req.headers, "x-forwarded-proto": "https", "x-forwarded-host": req.headers.host ?? "" };
  const upstream = http.request(
    { hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("Staging app is starting or unavailable.");
  });
  req.pipe(upstream);
};

https
  .createServer({ key: fs.readFileSync("/certs/server.key"), cert: fs.readFileSync("/certs/server.crt") }, forward)
  .listen(8443, () => console.log(`edge proxy https :8443 → ${target.href}`));

http
  .createServer((req, res) => {
    res.writeHead(308, { location: `https://${publicHost}:${publicPort}${req.url ?? "/"}` });
    res.end();
  })
  .listen(8080);
