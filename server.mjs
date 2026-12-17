import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const port = Number(process.env.PORT || 3200);
const origin = process.env.ADMIN_ORIGIN || "http://localhost:" + port;
const upstream = process.env.OPENLEARN_API_ORIGIN || "http://127.0.0.1:3101";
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
const key = tls ? "__Host-openlearn-admin" : "ol-admin";
const backendKey = upstream.startsWith("https:")
  ? "__Host-openlearn"
  : "ol-local";
const assets = new Map(
  [
    ["/", ["text/html", "index.html"]],
    ["/admin.js", ["text/javascript", "admin.js"]],
    ["/style.css", ["text/css", "style.css"]],
  ].map(([path, [type, file]]) => [
    path,
    [type, readFileSync(new URL(file, import.meta.url))],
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
  if (
    req.method !== "POST" ||
    !/^\/api\/(login|requests|approve|decline|logout)$/.test(req.url)
  )
    return error(404, "Unknown action.");
  if (
    req.headers.origin !== origin ||
    req.headers["content-type"] !== "application/json" ||
    req.headers["sec-fetch-site"] === "cross-site"
  )
    return error(403, "Invalid origin or content type.");
  const token = req.headers.cookie
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(key + "="))
    ?.slice(key.length + 1);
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
    if (login)
      data = { email: data?.email, password: data?.password, role: "Admin" };
    const r = await fetch(upstream + req.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        origin: upstream,
        "Content-Type": "application/json",
        ...(!login ? { cookie: backendKey + "=" + token } : {}),
      },
      body: JSON.stringify(data),
    });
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
