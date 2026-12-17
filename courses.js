const price = (d) =>
  d.price
    ? "LKR " +
      Math.round((d.price * (100 - d.discount)) / 100).toLocaleString("en-US") +
      (d.discount ? " (" + d.discount + "% off)" : "")
    : "Free";
const release = (value) =>
  value ? new Date(value).toLocaleString() : "Immediate";
export function courseReviews({ $, make, api, showPendingCourses }) {
  const dialog = $("courseDialog"),
    body = $("courseBody"),
    list = $("courseList");
  let current,
    page = 0,
    generation = 0,
    busy = false;
  function reset() {
    current = null;
    body.replaceChildren();
    $("courseTitle").textContent =
      $("revision").textContent =
      $("courseError").textContent =
        "";
    $("decision").reset();
  }
  function clear() {
    generation++;
    page = 0;
    dialog.close();
    reset();
    list.replaceChildren();
    $("coursePages").hidden = true;
  }
  function file(asset) {
    const a = make("a", asset.name);
    a.href = "/api/media?id=" + encodeURIComponent(asset.id);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function lessonPanel(l) {
    const box = make("details", "");
    const summary = make(
      "summary",
      l.title + " · " + l.kind + " · " + l.minutes + " min",
    );
    box.append(
      summary,
      make(
        "p",
        [
          l.visible ? "Visible" : "Hidden",
          l.required ? "Required" : "Optional",
          l.preview ? "Preview enabled" : "Private",
          "Release " + release(l.release),
        ].join(" · "),
      ),
    );
    if (l.body) box.append(make("p", l.body, "copy"));
    if (l.assignment) box.append(make("p", l.assignment.instructions, "copy"));
    if (l.url) box.append(make("code", l.url));
    if (l.file) box.append(file(l.file));
    for (const r of l.resources) box.append(file(r));
    if (l.quiz) {
      const q = l.quiz;
      box.append(
        make(
          "p",
          "Pass " +
            q.pass +
            "% · " +
            q.attempts +
            " attempts · " +
            (q.time ? q.time + " minutes" : "Untimed"),
        ),
      );
      for (const question of q.questions) {
        box.append(
          make("h4", question.text + " · " + question.marks + " marks"),
        );
        question.options.forEach((x, i) =>
          box.append(
            make(
              "p",
              (question.correct.includes(i) ? "✓ Correct · " : "• ") + x,
              question.correct.includes(i) ? "Approved" : "",
            ),
          ),
        );
        if (question.explanation) box.append(make("p", question.explanation));
      }
    }
    return box;
  }
  function review(item) {
    reset();
    current = item;
    const d = item.draft;
    $("courseTitle").textContent = d.title;
    $("revision").textContent = "Pending review · Revision " + item.version;
    const overview = make("div", "", "overview"),
      image = make("img", ""),
      info = make("div", "");
    image.src = "/" + d.photo + ".jpg";
    image.alt = "Submitted thumbnail";
    info.append(
      make("strong", item.name),
      make("p", [d.category, d.subcategory, d.level, d.language].join(" · ")),
      make("p", price(d)),
    );
    overview.append(image, info);
    body.append(overview, make("p", d.description, "copy"));
    for (const [label, value] of [
      ["Description", d.details],
      ["Learning outcomes", d.outcomes],
      ["Prerequisites", d.requirements || "None"],
      [
        "Course settings",
        [
          d.sequential ? "Sequential lessons" : "Open order",
          d.previews ? "Free previews on" : "Free previews off",
          d.certificate
            ? "Certificate at " + d.minimum + "%"
            : "No certificate",
          "Minimum pass " + d.pass + "%",
          "Release " + release(d.release),
        ].join(" · "),
      ],
    ]) {
      body.append(make("h3", label), make("p", value, "copy"));
    }
    body.append(make("h3", "Curriculum"));
    for (const [i, m] of d.modules.entries()) {
      const section = make("section", "", "unit");
      section.append(make("strong", i + 1 + ". " + m.title));
      if (m.outcome) section.append(make("p", m.outcome));
      for (const l of m.lessons) section.append(lessonPanel(l));
      body.append(section);
    }
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function card(item) {
    const d = item.draft,
      row = make("article", ""),
      image = make("img", ""),
      info = make("div", "", "info"),
      meta = make("div", "", "details");
    image.src = "/" + d.photo + ".jpg";
    image.alt = "";
    info.append(
      make("strong", d.title),
      make("p", item.name + " · Revision " + item.version),
    );
    meta.append(
      make("strong", price(d)),
      make(
        "small",
        d.modules.length +
          " modules · " +
          d.modules.reduce((n, m) => n + m.lessons.length, 0) +
          " lessons",
      ),
    );
    const button = make("button", "Review", "primary");
    button.onclick = () => review(item);
    row.append(image, info, meta, button);
    return row;
  }
  async function load() {
    const id = ++generation;
    $("coursePages").hidden = true;
    list.replaceChildren(make("p", "Loading submissions…", "empty"));
    try {
      const data = await api("review-queue", { page });
      if (!data || id !== generation) return;
      if (!page) showPendingCourses(data.items.length);
      if (!data.items.length && page) {
        page--;
        return load();
      }
      list.replaceChildren(...data.items.map(card));
      if (!data.items.length)
        list.append(make("p", "No courses awaiting review.", "empty"));
      $("coursePages").hidden = !page && data.items.length < 5;
      $("coursePage").textContent = "Page " + (page + 1);
      $("backPage").disabled = !page;
      $("forwardPage").disabled = data.items.length < 5;
    } catch (e) {
      if (id === generation)
        list.replaceChildren(make("p", e.message, "empty danger"));
    }
  }
  $("decision").onsubmit = async (e) => {
    e.preventDefault();
    if (!current || busy || !e.submitter) return;
    const decision = e.submitter.value,
      feedback = $("feedback").value.trim();
    const { slug, version, draft } = current;
    if (decision === "Changes Requested" && !feedback) {
      $("courseError").textContent =
        "Describe the changes the lecturer needs to make.";
      $("feedback").focus();
      return;
    }
    if (
      decision === "Published" &&
      !confirm(
        "Publish “" +
          draft.title +
          "” to students now?" +
          (feedback ? " Feedback is sent only when requesting changes." : ""),
      )
    )
      return;
    busy = true;
    const buttons = dialog.querySelectorAll("button,textarea");
    buttons.forEach((b) => (b.disabled = true));
    try {
      const result = await api("review-course", {
        slug,
        version,
        decision,
        feedback: decision === "Published" ? "" : feedback,
      });
      if (!result) return;
      dialog.close();
      $("notice").textContent =
        decision === "Published"
          ? draft.title + " published."
          : "Changes requested for " +
            draft.title +
            ". Feedback sent to the lecturer.";
      await load();
    } catch (err) {
      $("courseError").textContent =
        err.message + " Close and refresh to check the latest submission.";
    } finally {
      busy = false;
      buttons.forEach((b) => (b.disabled = false));
    }
  };
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault();
  };
  dialog.onclose = reset;
  $("closeCourse").onclick = () => dialog.close();
  $("refreshCourses").onclick = () => {
    $("notice").textContent = "";
    load();
  };
  $("backPage").onclick = () => {
    page--;
    load();
  };
  $("forwardPage").onclick = () => {
    page++;
    load();
  };
  return { clear, load };
}
