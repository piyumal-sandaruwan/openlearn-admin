import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
const token = randomBytes(32).toString("hex");
const origin = "http://localhost:32208";
const api = createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (req.url === "/api/login") {
    res.setHeader("Set-Cookie", "ol-local=" + token + "; Path=/; HttpOnly");
    res.end(JSON.stringify({ role: JSON.parse(Buffer.concat(chunks)).role }));
  } else
    res.end(
      JSON.stringify({
        authenticated: req.headers.cookie === "ol-local=" + token,
      }),
    );
});
api.listen(32209, "127.0.0.1");
process.env.ADMIN_ORIGIN = origin;
process.env.OPENLEARN_API_ORIGIN = "http://127.0.0.1:32209";
const { server } = await import("./server.mjs");
server.listen(32208, "127.0.0.1");
after(() => {
  server.close();
  api.close();
});
function send(action, cookie = "", source = origin) {
  return fetch(origin + "/api/" + action, {
    method: "POST",
    headers: { origin: source, "content-type": "application/json", cookie },
    body: JSON.stringify({ role: "Lecturer" }),
  });
}
test("Only review actions, admin login and logout are routed", async () => {
  assert.equal((await send("requests")).status, 401);
  assert.equal((await send("grant")).status, 404);
  assert.equal(
    (await send("login", "", "https://example.invalid")).status,
    403,
  );
  const response = await send("login");
  assert.equal((await response.json()).role, "Admin");
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly; Path=\/; SameSite=Strict/);
  const result = await send("requests", cookie.split(";")[0] + "; extra=test");
  assert.ok((await result.json()).authenticated);
  assert.match(result.headers.get("cache-control"), /no-store/);
  assert.match(
    (await send("logout", cookie.split(";")[0])).headers.get("set-cookie"),
    /Max-Age=0/,
  );
});
