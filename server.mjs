import { Readable } from "node:stream";
import { dashboard } from "./dashboard.mjs";
import { pipeline } from "node:stream/promises";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const demo =
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv.includes("--demo");
const port = Number(process.env.PORT || 3200);
const origin = process.env.ADMIN_ORIGIN || "http://localhost:" + port;
const upstream = demo
  ? "http://127.0.0.1:3102"
  : process.env.OPENLEARN_API_ORIGIN || "http://127.0.0.1:3101";
if (demo && (origin !== "http://localhost:3200" || port !== 3200))
  throw Error("Demo mode requires localhost:3200.");
for (const address of [origin, upstream]) {
  const url = new URL(address);
  if (
    url.origin !== address ||
    !(
      url.protocol === "https:" ||
      /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(address)
    )
  )
    throw Error("Use an HTTPS origin or explicit loopback address.");
}
if (new URL(origin).hostname === new URL(upstream).hostname)
  throw Error("Use distinct hostnames for the admin and public sites.");
const tls = origin.startsWith("https:");
const key = demo
  ? "ol-admin-demo"
  : tls
    ? "__Host-openlearn-admin"
    : "ol-admin";
const backendKey = demo
  ? "ol-demo"
  : upstream.startsWith("https:")
    ? "__Host-openlearn"
    : "ol-local";
const assets = new Map(
  [
    ["/", ["text/html", "index.html"]],
    ["/courses.js", ["text/javascript", "courses.js"]],
    ["/admin.js", ["text/javascript", "admin.js"]],
    ["/style.css", ["text/css", "style.css"]],
  ].map(([path, [type, file]]) => [
    path,
    [
      type,
      demo && file === "index.html"
        ? readFileSync(new URL(file, import.meta.url), "utf8").replace(
            "<body>",
            "<body data-demo>",
          )
        : readFileSync(new URL(file, import.meta.url)),
    ],
  ]),
);
export const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", "application/json");
  function error(status, message) {
    res.statusCode = status;
    res.end(JSON.stringify({ error: message }));
  }
  if (req.headers.host !== new URL(origin).host)
    return error(403, "Invalid host.");
  if (req.method === "GET" && assets.has(req.url)) {
    const [type, file] = assets.get(req.url);
    res.setHeader("Content-Type", type + "; charset=utf-8");
    return res.end(file);
  }
  const token = req.headers.cookie
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(key + "="))
    ?.slice(key.length + 1);
  const media =
    /^\/api\/media\?id=[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(
      req.url,
    );
  const cover = /^\/\d{1,12}\.jpg$/.test(req.url);
  if (req.method === "GET" && (media || cover)) {
    if (!/^[a-f0-9]{64}$/.test(token || ""))
      return error(401, "Sign in to continue.");
    if (req.headers["sec-fetch-site"] === "cross-site")
      return error(403, "Access denied.");
    const range = req.headers.range;
    if (range && !/^bytes=\d+-\d*$/.test(range))
      return error(416, "Invalid range.");
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    try {
      const r = await fetch(upstream + req.url, {
        redirect: "error",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(120000),
        ]),
        headers: {
          "accept-encoding": "identity",
          ...(media ? { cookie: backendKey + "=" + token } : {}),
          ...(range ? { range } : {}),
        },
      });
      if (!r.ok) {
        await r.body?.cancel();
        return error(r.status, "File unavailable. Refresh the review queue.");
      }
      res.statusCode = r.status;
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; sandbox; frame-ancestors 'none'",
      );
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      for (const name of [
        "content-type",
        "content-length",
        "content-disposition",
        "content-range",
        "accept-ranges",
      ]) {
        const value = r.headers.get(name);
        if (value) res.setHeader(name, value);
      }
      await pipeline(Readable.fromWeb(r.body), res);
    } catch {
      if (!res.headersSent && !res.destroyed) error(502, "Media unavailable.");
      else res.destroy();
    }
    return;
  }
  if (
    req.method !== "POST" ||
    !/^\/api\/(dashboard|login|requests|approve|decline|logout|review-queue|review-course)$/.test(
      req.url,
    )
  )
    return error(404, "Unknown action.");
  if (
    req.headers.origin !== origin ||
    req.headers["content-type"] !== "application/json" ||
    req.headers["sec-fetch-site"] === "cross-site"
  )
    return error(403, "Invalid origin or content type.");
  const login = req.url === "/api/login";
  if (!login && !/^[a-f0-9]{64}$/.test(token || ""))
    return error(401, "Sign in to continue.");
  try {
    let bytes = 0;
    const parts = [];
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 8192) return error(413, "Request too large.");
      parts.push(chunk);
    }
    let data;
    try {
      data = JSON.parse(Buffer.concat(parts).toString());
    } catch {
      return error(400, "Invalid request.");
    }
    if (login && demo) {
      if (data?.email !== "" || data?.password !== "")
        return error(400, "Leave both fields empty for demo access.");
      data = { role: "Admin" };
    } else if (login)
      data = { email: data?.email, password: data?.password, role: "Admin" };
    const post = (path, payload) =>
      fetch(upstream + path, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        headers: {
          origin: upstream,
          "Content-Type": "application/json",
          ...(!login ? { cookie: backendKey + "=" + token } : {}),
        },
        body: JSON.stringify(payload),
      });
    const r =
      req.url === "/api/dashboard"
        ? await dashboard(post)
        : await post(demo && login ? "/api/demo" : req.url, data);
    const result = await r.json();
    const clear = req.url === "/api/logout" || r.status === 401;
    if ((login && r.ok) || clear) {
      const session = r.headers.get("set-cookie")?.split(";")[0] || "";
      if (
        !clear &&
        (!session.startsWith(backendKey + "=") ||
          !/^[a-f0-9]{64}$/.test(session.slice(backendKey.length + 1)))
      )
        return error(502, "Invalid session.");
      res.setHeader(
        "Set-Cookie",
        key +
          "=" +
          (clear ? "" : session.slice(backendKey.length + 1)) +
          "; HttpOnly; Path=/; SameSite=Strict; Max-Age=" +
          (clear ? 0 : 28800) +
          (tls ? "; Secure" : ""),
      );
    }
    res.statusCode = r.status;
    res.end(JSON.stringify(result));
  } catch {
    error(502, "OpenLearn is unavailable. Check the API connection.");
  }
});
if (process.argv[1] === fileURLToPath(import.meta.url))
  server.listen(port, "127.0.0.1", () =>
    console.log("OpenLearn Admin " + origin),
  );
