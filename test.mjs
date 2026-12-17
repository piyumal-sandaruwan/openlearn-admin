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
  } else if (
    req.url === "/api/review-queue" &&
    JSON.parse(Buffer.concat(chunks)).page === 0
  ) {
    res.end(JSON.stringify({ items: [{ draft: "private course" }] }));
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
test("Dashboard requires a session and returns a count without private drafts", async () => {
  const cookie = "ol-admin=" + token;
  assert.equal((await send("dashboard")).status, 401);
  assert.equal(
    (await send("dashboard", cookie, "https://invalid.example")).status,
    403,
  );
  const r = await send("dashboard", cookie);
  assert.deepEqual(await r.json(), { authenticated: true, pendingCourses: 1 });
  assert.match(r.headers.get("cache-control"), /no-store/);
});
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
test("Course decisions require admin session and matching origin", async () => {
  const cookie = "ol-admin=" + token;
  for (const action of ["review-queue", "review-course"]) {
    assert.equal((await send(action)).status, 401);
    assert.equal(
      (await send(action, cookie, "https://invalid.example")).status,
      403,
    );
    assert.ok((await (await send(action, cookie)).json()).authenticated);
  }
  assert.equal((await send("publish", cookie)).status, 404);
  const url = origin + "/api/media?id=11111111-2222-4333-8444-555555555555";
  assert.equal((await fetch(url)).status, 401);
  const file = await fetch(url, { headers: { cookie } });
  assert.ok((await file.json()).authenticated);
  assert.match(file.headers.get("content-security-policy"), /sandbox/);
  assert.equal(
    (await fetch(url + "&bad=1", { headers: { cookie } })).status,
    404,
  );
  assert.equal(
    (await fetch(url, { method: "DELETE", headers: { cookie } })).status,
    404,
  );
});
