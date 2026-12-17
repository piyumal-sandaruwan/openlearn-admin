import { courseReviews } from "./courses.js";
const $ = (id) => document.getElementById(id);
const demo = document.body.hasAttribute("data-demo");
if (demo) {
  document.querySelector(".brand span").textContent = "Admin demo";
  document.querySelector("#login p").textContent =
    "Local demo · Leave both fields empty and click Sign in to review demo courses.";
  $("email").disabled = $("password").disabled = true;
}
const modal = document.querySelector("dialog");
const make = (tag, text, cls = "") => {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  return el;
};
let status = "Pending",
  page = 0,
  selected,
  sequence = 0,
  timer;
function showPendingCourses(count) {
  $("courses").textContent =
    "Course reviews" +
    (count == null ? "" : " · " + (count >= 5 ? "5+" : count));
}
const reviews = courseReviews({ $, make, api, showPendingCourses });
function switchQueue(courses) {
  clearTimeout(timer);
  sequence++;
  $("notice").textContent = "";
  $("queue").hidden = courses;
  $("courseQueue").hidden = !courses;
  $("courses").setAttribute("aria-pressed", String(courses));
  $("lecturers").setAttribute("aria-pressed", String(!courses));
  if (courses) reviews.load();
  else {
    reviews.clear();
    load();
  }
}
$("courses").onclick = () => switchQueue(true);
$("lecturers").onclick = () => switchQueue(false);
function signOut() {
  showPendingCourses(null);
  $("lecturers").textContent = "Lecturer requests";
  reviews.clear();
  $("queues").hidden = $("courseQueue").hidden = true;
  $("courses").setAttribute("aria-pressed", "false");
  $("lecturers").setAttribute("aria-pressed", "true");
  sequence++;
  clearTimeout(timer);
  modal.close();
  $("queue").hidden = $("logout").hidden = true;
  $("login").hidden = false;
  $("results").replaceChildren();
  $("search").value = "";
  $("notice").textContent = "";
  $("person").textContent = $("id").textContent = "";
  selected = null;
  status = "Pending";
  page = 0;
}
async function api(action, data = {}) {
  const response = await fetch("/api/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (response.status === 401 && action !== "login") {
    signOut();
    return;
  }
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Request failed.");
  return result;
}
function review(item) {
  selected = item;
  $("person").textContent = item.name + " · " + item.email;
  $("id").textContent = item.accountId;
  $("verified").checked = false;
  $("reviewError").textContent = "";
  modal.showModal();
}
async function load() {
  const id = ++sequence;
  const results = $("results");
  results.replaceChildren();
  $("pages").hidden = true;
  try {
    const search = $("search").value.trim();
    const overview = !page && status === "Pending" && !search;
    const data = overview
      ? await api("dashboard")
      : await api("requests", { page, status, search });
    if (!data || id !== sequence) return;
    if (overview) showPendingCourses(data.pendingCourses);
    $("lecturers").textContent =
      "Lecturer requests · " + (data.counts.Pending || 0);
    if (!data.items.length && page) {
      page = 0;
      return load();
    }
    $("queues").hidden = $("queue").hidden = $("logout").hidden = false;
    $("login").hidden = true;
    $("tabs").replaceChildren(
      ...["Pending", "Approved", "Declined"].map((s) => {
        const btn = make("button", s + " " + (data.counts[s] || 0));
        btn.setAttribute("aria-pressed", String(s === status));
        btn.onclick = () => {
          status = s;
          page = 0;
          $("notice").textContent = "";
          load();
        };
        return btn;
      }),
    );
    if (!data.items.length)
      results.append(
        make(
          "p",
          $("search").value
            ? "No matching requests."
            : "No " + status.toLowerCase() + " requests.",
          "empty",
        ),
      );
    for (const item of data.items) {
      const row = make("article", "");
      const info = make("div", "", "info");
      info.append(make("strong", item.name), make("p", item.email));
      const details = make("div", "", "details");
      details.append(make("small", "Request ID"), make("code", item.accountId));
      row.append(
        make("span", item.name[0].toUpperCase(), "avatar"),
        info,
        details,
      );
      if (status === "Pending") {
        const btn = make("button", "Review", "primary");
        btn.onclick = () => review(item);
        row.append(btn);
      } else {
        const decision = make("div", "", "decision");
        decision.append(
          make("strong", status, status),
          make(
            "small",
            item.reviewed ? new Date(item.reviewed).toLocaleDateString() : "",
          ),
        );
        row.append(decision);
      }
      results.append(row);
    }
    $("total").textContent = data.total + " results · Page " + (page + 1);
    $("pages").hidden = data.total <= 20;
    $("prev").disabled = !page;
    $("next").disabled = (page + 1) * 20 >= data.total;
  } catch (err) {
    if (id === sequence) {
      $("notice").textContent = err.message;
      if ($("queue").hidden) $("login").hidden = false;
    }
  }
}
$("login").onsubmit = async (e) => {
  e.preventDefault();
  $("authError").textContent = $("notice").textContent = "";
  const btn = $("login").querySelector("button");
  btn.disabled = true;
  try {
    await api("login", {
      email: demo ? "" : $("email").value,
      password: demo ? "" : $("password").value,
    });
    $("login").reset();
    await load();
  } catch (err) {
    $("authError").textContent = err.message;
  } finally {
    btn.disabled = false;
  }
};
$("review").onsubmit = async (e) => {
  e.preventDefault();
  const action = e.submitter?.value;
  if (!selected || !["approve", "decline"].includes(action)) return;
  const { accountId, email } = selected;
  const buttons = modal.querySelectorAll("button");
  buttons.forEach((b) => (b.disabled = true));
  modal.oncancel = (e) => e.preventDefault();
  try {
    if (!(await api(action, { accountId, email }))) return;
    modal.close();
    $("notice").textContent =
      action === "approve"
        ? "Lecturer approved. They can now sign in."
        : "Request declined. Lecturer access remains blocked.";
    await load();
  } catch (err) {
    $("reviewError").textContent = err.message;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
    modal.oncancel = null;
  }
};
$("cancel").onclick = () => modal.close();
$("refresh").onclick = () => {
  $("notice").textContent = "";
  load();
};
$("search").oninput = () => {
  clearTimeout(timer);
  page = 0;
  timer = setTimeout(load, 250);
};
$("prev").onclick = () => {
  page--;
  load();
};
$("next").onclick = () => {
  page++;
  load();
};
$("logout").onclick = async () => {
  try {
    await api("logout");
    signOut();
  } catch (err) {
    $("notice").textContent = err.message;
  }
};
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
load();
