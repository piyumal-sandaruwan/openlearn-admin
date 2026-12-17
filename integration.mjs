import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const cwd = resolve(process.env.OPENLEARN_PROJECT || "../learnora");
const { chromium } = createRequire(resolve(cwd, "package.json"))(
  "@playwright/test",
);
const backend = "http://127.0.0.1:32331",
  admin = "http://localhost:32332";
const env = {
  ...process.env,
  OPENLEARN_DATA_DIR: mkdtempSync(resolve(tmpdir(), "review-test-")),
  OPENLEARN_ORIGIN: backend,
  OPENLEARN_LOCAL_DEMO: "0",
};
process.env.ADMIN_ORIGIN = admin;
process.env.OPENLEARN_API_ORIGIN = backend;
const { server } = await import("./server.mjs");
const app = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    "32331",
  ],
  { cwd, env, windowsHide: true },
);
let browser;
try {
  server.listen(32332, "127.0.0.1");
  for (let i = 0; i < 80; i++) {
    if (app.exitCode !== null) throw Error("Backend unavailable");
    if (
      await fetch(backend)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const password = randomUUID(),
    staff = "staff@example.org",
    email = "author@example.org";
  assert.equal(
    spawnSync(process.execPath, ["scripts/admin.mjs", staff], {
      cwd,
      env,
      input: password,
      windowsHide: true,
    }).status,
    0,
  );
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  const author = await browser.newContext();
  async function post(action, data) {
    const r = await author.request.post(backend + "/api/" + action, {
      data,
      headers: { origin: backend },
    });
    assert.equal(r.status(), 200, action);
    return r.json();
  }
  const account = { email, password, role: "Lecturer" };
  const { accountId } = await post("register", {
    ...account,
    name: "Anjali Fernando",
  });
  await page.goto(admin);
  await page.fill("#email", staff);
  await page.fill("#password", password);
  await page.click("#login button");
  await page.click("#results button");
  await page.check("#verified");
  await page.click("[value=approve]");
  await page.waitForSelector("#review", { state: "hidden" });
  await post("login", account);
  const upload = await author.request.post(
    backend + "/api/media?name=notes.txt",
    {
      headers: { origin: backend, "Content-Type": "text/plain" },
      data: "Lecture notes",
    },
  );
  const { asset } = await upload.json();
  const draft = {
    title: "Foundations of Typography",
    category: "Design",
    level: "Beginner",
    photo: 1181675,
    description: "Learn to build a clear typographic hierarchy.",
    details:
      "Explore scale, contrast and readability through practical projects.",
    subcategory: "Graphic design",
    language: "English",
    outcomes: "Create accessible layouts",
    price: 500,
    discount: 10,
    requirements: "",
    certificate: true,
    minimum: 100,
    pass: 60,
    sequential: true,
    previews: false,
    release: "",
    modules: [
      {
        id: randomUUID(),
        title: "Introduction",
        outcome: "Choose a typeface",
        lessons: [
          {
            id: randomUUID(),
            title: "Type families",
            kind: "Rich Text Article",
            minutes: 5,
            visible: true,
            preview: false,
            required: true,
            release: "",
            body: "Read the notes.",
            url: "",
            resources: [{ id: asset.id, name: asset.name }],
          },
        ],
      },
    ],
  };
  const { slug, version } = await post("submit", {
    slug: "",
    version: 0,
    draft,
  });
  await page.click("#courses");
  await page.click("#courseList button");
  await page.click("summary");
  const media = await page.request.get(
    await page
      .locator(".unit a")
      .getAttribute("href")
      .then((path) => admin + path),
  );
  assert.equal(await media.text(), "Lecture notes");
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector("#courseDialog").scrollWidth <=
            document.querySelector("#courseDialog").clientWidth,
      ),
    );
    if (process.env.REVIEW_SCREENSHOT)
      await page.screenshot({
        path: process.env.REVIEW_SCREENSHOT + width + ".jpg",
      });
  }
  await page.click("#decision button:first-child");
  await page.waitForSelector("#courseError:not(:empty)");
  await page.fill("#feedback", "Please clarify the prerequisites.");
  await page.click("#decision button:first-child");
  await page.waitForSelector("#courseList .empty");
  const builder = await author.newPage();
  await builder.goto(backend + "/dashboard/lecturer/builder/" + slug);
  await builder.getByText(/Please clarify the prerequisites/).waitFor();
  draft.requirements = "A text editor";
  await post("submit", { slug, version: version + 1, draft });
  await page.click("#refreshCourses");
  await page.click("#courseList button");
  await page.getByText("A text editor").waitFor();
  page.once("dialog", (d) => d.accept());
  await page.click("#decision .primary");
  await page.waitForSelector("#courseList .empty");
  assert.match(
    await (await fetch(backend + "/courses/" + slug)).text(),
    /Foundations of Typography/,
  );
  assert.equal(
    (await page.request.get(admin + "/api/media?id=" + asset.id)).status(),
    404,
  );
  console.log(
    "Passed lecturer approval, course feedback, revision, publication and media access checks.",
  );
} finally {
  await browser?.close();
  server.close();
  app.kill();
}
