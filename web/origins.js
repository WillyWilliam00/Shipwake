// "Where from?": a dialog listing the tasks and learnings that brought a technology in, each with its
// pull requests and commits on GitHub. One dialog per page, opened from any technology's button.
import { api, h, t, time } from "./lib.js";

/** The dialog and a button factory: `button(tech)` opens it for `{id, name}`. */
export function originsDialog() {
  const title = h("h1", { id: "origins-title" });
  const body = h("div", { class: "origins-body", "aria-live": "polite", "aria-busy": "false" });
  const el = h("dialog", { class: "wide origins", "aria-labelledby": "origins-title", closedby: "any" },
    h("div", { class: "dialog-head" }, title,
      h("form", { method: "dialog" }, h("button", { value: "close", class: "small", autofocus: true }, t("origins.close")))),
    body);
  let controller;

  // a link inside the dialog leaves the page: close it so focus and scroll belong to the new page
  el.addEventListener("click", (event) => { if (event.target.closest("a[href]")) el.close(); });
  el.addEventListener("close", () => controller?.abort());

  async function open(tech) {
    controller?.abort();
    controller = new AbortController();
    title.textContent = t("origins.title", { name: tech.name });
    body.setAttribute("aria-busy", "true");
    body.replaceChildren(h("p", { class: "hint" }, t("origins.loading")));
    el.showModal();
    try {
      const data = await api(`tech/${tech.id}/sources`, { signal: controller.signal });
      body.replaceChildren(...content(data));
    } catch (e) {
      if (e.name === "AbortError") return;
      body.replaceChildren(h("p", { class: "error", role: "alert" }, e.message));
    } finally {
      body.setAttribute("aria-busy", "false");
    }
  }

  const button = (tech) => h("button", {
    type: "button", class: "small", "aria-haspopup": "dialog", "aria-label": t("origins.label", { name: tech.name }), onclick: () => open(tech),
  }, t("origins.button"));

  return { el, open, button };
}

/** `hide`: a source titled like its record says nothing new. */
function sources(list, hide = "") {
  if (!list.length) return h("p", { class: "hint" }, t("origins.nosources"));
  return h("ul", { class: "origin-sources", "aria-label": t("origins.sources") }, list.map((s) => h("li", {},
    h("a", { href: s.url, rel: "noreferrer" }, s.label),
    s.title && s.title !== hide ? h("span", {}, s.title) : null)));
}

function content(data) {
  const tasks = data.tasks.map((x) => h("li", { class: "origin" },
    h("a", { href: `/task/${x.id}`, class: "origin-title" }, x.title),
    h("div", { class: "meta" }, x.ticket ? h("span", { class: "ticket" }, x.ticket) : null, h("span", {}, x.repo), time(x.date)),
    sources(x.sources, x.title)));
  // learnings have no page of their own: they are shown on their task's page
  const learnings = data.learnings.map((l) => h("li", { class: "origin" },
    l.task_id ? h("a", { href: `/task/${l.task_id}`, class: "origin-title" }, l.title) : h("span", { class: "origin-title" }, l.title),
    l.task_id ? h("div", { class: "meta" }, t("origins.learning.task"), " ", l.ticket ? h("span", { class: "ticket" }, l.ticket) : null, h("span", {}, l.task_title ?? `#${l.task_id}`)) : null,
    sources(l.sources, l.task_title)));
  if (!tasks.length && !learnings.length) return [h("p", { class: "hint" }, t("origins.unused"))];
  return [
    tasks.length ? h("section", { "aria-labelledby": "origins-tasks" }, h("h2", { id: "origins-tasks" }, t("origins.tasks", { n: tasks.length })), h("ul", { class: "origins-list" }, tasks)) : null,
    learnings.length ? h("section", { "aria-labelledby": "origins-learnings" }, h("h2", { id: "origins-learnings" }, t("origins.learnings", { n: learnings.length })), h("ul", { class: "origins-list" }, learnings)) : null,
  ];
}
