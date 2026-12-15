// Owner-only controls: approve or exclude new repositories, edit or delete a learning, "Not a technology".
// The server refuses these calls from readers too; the UI simply never shows them.
import { announce, api, h, t } from "./lib.js";

/**
 * Repositories awaiting approval, each with Keep / Exclude. `onDone(repo)` runs after a decision.
 * Renders nothing when the list is empty.
 */
export function repoApprovals(repos, { onDone = () => {}, heading = "h2" } = {}) {
  const pending = repos.filter((r) => r.state === "pending-approval");
  if (!pending.length) return null;
  const list = h("ul", { class: "approvals" });
  const status = h("p", { class: "hint", role: "status" });
  for (const repo of pending) {
    const item = h("li", {},
      h("span", {}, t("repos.found"), " ", h("code", {}, repo.name), " — ", t("repos.counts", { prs: repo.prs, commits: repo.commits })),
      h("span", { class: "actions" },
        h("button", { type: "button", class: "small primary", onclick: () => decide(repo, "approve", item) }, t("repos.keep")),
        h("button", { type: "button", class: "small", onclick: () => decide(repo, "exclude", item) }, t("repos.exclude"))));
    list.append(item);
  }
  async function decide(repo, action, item) {
    for (const b of item.querySelectorAll("button")) b.disabled = true;
    try {
      await api(`repos/${action}`, { method: "POST", body: { name: repo.name } });
      item.remove();
      const message = t(action === "approve" ? "repos.kept" : "repos.excluded", { name: repo.name });
      status.textContent = message;
      announce(message);
      onDone(repo);
    } catch (e) {
      status.textContent = e.message;
      for (const b of item.querySelectorAll("button")) b.disabled = false;
    }
  }
  // in the page notice (outside <main>) the title is not a heading, so the page outline stays the page's own
  const id = `approvals-${heading}`;
  return h("section", { class: "repo-approvals", "aria-labelledby": id },
    h(heading, { id, class: "approvals-title" }, t("repos.awaiting")), h("p", { class: "hint" }, t("repos.lead")), list, status);
}

const csv = (text) => text.split(",").map((x) => x.trim()).filter(Boolean);

/** Edit and Delete buttons for a learning card, with their dialogs. `onChange` re-renders the page. */
export function learningActions(l, onChange) {
  const titleId = `learning-edit-${l.id}`;
  const error = h("p", { class: "error", role: "alert" });
  const fields = {
    title: h("input", { type: "text", name: "title", value: l.title, required: true, minlength: 5, maxlength: 200, autofocus: true }),
    body: h("textarea", { name: "body", rows: 8, required: true, minlength: 20, maxlength: 4000 }, l.body),
    keywords: h("input", { type: "text", name: "keywords", value: l.keywords.join(", "), "aria-describedby": `${titleId}-csv` }),
    techs: h("input", { type: "text", name: "techs", value: l.techs.map((x) => x.name).join(", "), "aria-describedby": `${titleId}-csv` }),
  };
  const edit = h("dialog", { "aria-labelledby": titleId, class: "wide" },
    h("form", { method: "dialog", onsubmit: save },
      h("h1", { id: titleId }, t("learning.edit.title")),
      h("label", {}, t("learning.field.title"), fields.title),
      h("label", {}, t("learning.field.body"), fields.body),
      h("label", {}, t("learning.field.keywords"), fields.keywords),
      h("label", {}, t("learning.field.techs"), fields.techs),
      h("p", { class: "hint", id: `${titleId}-csv` }, t("learning.field.csv")),
      error,
      h("div", { class: "row" },
        h("button", { value: "cancel", formnovalidate: true }, t("merge.cancel")),
        h("button", { value: "save", class: "primary" }, t("learning.save")))));

  async function save(event) {
    if (event.submitter?.value !== "save") return; // Cancel closes the dialog
    event.preventDefault(); // stay open until the server accepts the change
    error.textContent = "";
    try {
      await api(`learning/${l.id}`, { method: "PUT", body: {
        title: fields.title.value, body: fields.body.value, keywords: csv(fields.keywords.value), techs: csv(fields.techs.value),
      } });
      edit.close();
      announce(t("learning.saved"));
      onChange();
    } catch (e) {
      error.textContent = e.message;
    }
  }

  const delTitle = `learning-delete-${l.id}`;
  const del = h("dialog", { "aria-labelledby": delTitle, closedby: "any" },
    h("form", { method: "dialog" },
      h("h1", { id: delTitle }, t("learning.delete.title")),
      h("p", {}, t("learning.delete.lead", { title: l.title })),
      h("div", { class: "row" },
        h("button", { value: "cancel", autofocus: true }, t("merge.cancel")),
        h("button", { value: "delete", class: "danger" }, t("learning.delete")))));
  del.addEventListener("close", async () => {
    const choice = del.returnValue;
    del.returnValue = "";
    if (choice !== "delete") return;
    try {
      await api(`learning/${l.id}`, { method: "DELETE", body: {} });
      announce(t("learning.deleted", { title: l.title }));
      onChange();
    } catch (e) {
      announce(e.message);
    }
  });

  return h("div", { class: "card-actions" },
    h("button", { type: "button", class: "small", "aria-label": t("learning.edit.label", { title: l.title }), onclick: () => { error.textContent = ""; edit.showModal(); } }, t("learning.edit")),
    h("button", { type: "button", class: "small", "aria-label": t("learning.delete.label", { title: l.title }), onclick: () => del.showModal() }, t("learning.delete")),
    edit, del);
}

/**
 * "Not a technology" for `tech` ({name, tasks, learnings}): a button and its confirmation, which says how
 * many tasks and learnings lose it. `onDone(result)` runs once the server removed it.
 */
export function notTechAction(tech, onDone) {
  const titleId = `not-tech-${String(tech.name).replace(/\W+/g, "-")}`;
  const dialog = h("dialog", { "aria-labelledby": titleId, closedby: "any" },
    h("form", { method: "dialog" },
      h("h1", { id: titleId }, t("tech.ignore.title", { name: tech.name })),
      h("p", {}, t("tech.ignore.lead", { name: tech.name, tasks: tech.tasks, learnings: tech.learnings })),
      h("p", { class: "hint" }, t("tech.ignore.hint")),
      h("div", { class: "row" },
        h("button", { value: "cancel", autofocus: true }, t("merge.cancel")),
        h("button", { value: "ignore", class: "danger" }, t("tech.ignore")))));
  dialog.addEventListener("close", async () => {
    const choice = dialog.returnValue;
    dialog.returnValue = "";
    if (choice !== "ignore") return;
    try {
      const r = await api("tech/ignore", { method: "POST", body: { name: tech.name } });
      announce(t("tech.ignore.done", { name: r.ignored }));
      onDone(r);
    } catch (e) {
      announce(e.message);
    }
  });
  return [h("button", { type: "button", class: "small", "aria-label": t("tech.ignore.label", { name: tech.name }), onclick: () => dialog.showModal() }, t("tech.ignore")), dialog];
}

/** Settings: names marked "Not a technology", each with Undo. Renders nothing when there are none. */
export async function ignoredTechs({ signal } = {}) {
  const { ignored } = await api("ignored", { signal });
  if (!ignored.length) return null;
  const status = h("p", { class: "hint", role: "status" });
  const list = h("ul", { class: "repo-list" }, ignored.map((x) => {
    const item = h("li", {},
      h("span", {}, h("span", { class: "name" }, x.name), x.aliases.length ? h("span", { class: "counts" }, ` ${t("tech.aka", { aliases: x.aliases.join(", ") })}`) : null),
      h("button", { type: "button", class: "small", "aria-label": t("tech.unignore.label", { name: x.name }), onclick: async () => {
        try {
          await api("tech/unignore", { method: "POST", body: { name: x.name } });
          item.remove();
          status.textContent = t("tech.unignore.done", { name: x.name });
        } catch (e) {
          status.textContent = e.message;
        }
      } }, t("tech.unignore")));
    return item;
  }));
  return h("section", { class: "panel", "aria-labelledby": "ignored-h" },
    h("h2", { id: "ignored-h" }, t("tech.ignored.title")), h("p", { class: "lead" }, t("tech.ignored.lead")), list, status);
}
