// Read views: recent work, search, technologies, technology detail, task detail.
import { announce, api, debounce, fmtDate, h, highlighted, pageHead, t, techChips, time } from "./lib.js";
import { navigate } from "./app.js";
import { learningActions, notTechAction } from "./owner.js";
import { originsDialog } from "./origins.js";

function stats(s) {
  const item = (n, key) => h("span", {}, h("b", {}, n), " ", t(key));
  return h("p", { class: "stats" },
    item(s.tasks, "stats.tasks"), item(s.learnings, "stats.learnings"), item(s.technologies, "stats.technologies"),
    item(s.repos, "stats.repos"), s.pending ? item(s.pending, "stats.pending") : null);
}

function taskCard(task, headingLevel = "h3") {
  return h("article", { class: "card" },
    h(headingLevel, {}, h("a", { href: `/task/${task.id}` }, task.title)),
    h("div", { class: "meta" },
      task.ticket ? h("span", { class: "ticket" }, task.ticket) : null,
      time(task.last_at),
      task.learnings ? h("span", {}, t("task.learnings", { n: task.learnings })) : null),
    task.summary ? h("p", {}, task.summary) : null,
    techChips(task.techs));
}

/** `owner`: show Edit / Delete; `onChange` re-renders the page after a change. */
function learningCard(l, { showTask = true, owner = false, onChange = () => {} } = {}) {
  return h("article", { class: "card learning" },
    h("div", { class: "card-head" }, h("h3", {}, l.title), owner ? learningActions(l, onChange) : null),
    h("p", { class: "body-text" }, l.body),
    h("div", { class: "meta" },
      showTask && l.task_id ? h("a", { href: `/task/${l.task_id}` }, l.task_title ?? `#${l.task_id}`) : null,
      l.repo ? h("span", {}, l.repo) : null,
      time(l.learned_at)),
    techChips(l.techs));
}

export async function homeView({ query, signal }) {
  const before = query.get("before");
  const data = await api(`home${before ? `?before=${encodeURIComponent(before)}` : ""}`, { signal });
  const weeks = data.weeks.map((w) => h("section", { class: "week", "aria-labelledby": `w-${w.week}` },
    h("h2", { id: `w-${w.week}` }, t("home.week", { date: fmtDate(w.week) })),
    w.repos.map((r) => h("div", { class: "repo-group" }, h("h3", {}, r.repo), h("div", { class: "cards" }, r.tasks.map((x) => taskCard(x, "h4")))))));
  return h("div", {},
    pageHead(t("home.title"), stats(data.stats)),
    weeks.length ? weeks : h("p", { class: "empty" }, t("home.empty")),
    data.next_before ? h("p", {}, h("a", { class: "button", href: `/?before=${encodeURIComponent(data.next_before)}` }, t("home.older"))) : null);
}

export async function searchView({ query }) {
  const q = query.get("q") ?? "";
  const input = h("input", {
    type: "search", name: "q", id: "q", value: q, placeholder: t("search.placeholder"), autocomplete: "off",
    enterkeyhint: "search", spellcheck: "false", "aria-describedby": "search-hint",
  });
  const results = h("div", { id: "results" });
  const count = h("p", { class: "results-count", id: "results-count" });
  let controller;

  async function run(value) {
    controller?.abort();
    controller = new AbortController();
    const text = value.trim();
    // shareable URL without a history entry per keystroke
    navigate(`/search${text ? `?q=${encodeURIComponent(text)}` : ""}`, { replace: true, rerender: false });
    if (!text) {
      count.textContent = "";
      results.replaceChildren(h("p", { class: "empty", id: "search-hint" }, t("search.hint")));
      return;
    }
    try {
      const data = await api(`search?q=${encodeURIComponent(text)}`, { signal: controller.signal });
      const message = data.results.length ? t("search.count", { n: data.results.length, q: text }) : t("search.none", { q: text });
      count.textContent = message;
      announce(message);
      results.replaceChildren(h("div", { class: "cards" }, data.results.map(resultCard)));
    } catch (e) {
      if (e.name !== "AbortError") count.textContent = e.message;
    }
  }

  const live = debounce(run, 180);
  input.addEventListener("input", () => live(input.value));
  const form = h("form", { class: "search-box", role: "search", onsubmit: (e) => { e.preventDefault(); run(input.value); } },
    h("label", { for: "q", class: "visually-hidden" }, t("search.label")), input);
  queueMicrotask(() => run(q));
  setTimeout(() => input.focus(), 0);
  return h("div", {}, h("h1", { class: "visually-hidden" }, t("search.title")), form, count, results);
}

function resultCard(r) {
  const href = r.type === "task" ? `/task/${r.id}` : `/task/${r.task_id}`;
  return h("article", { class: `card ${r.type === "learning" ? "learning" : ""}` },
    h("span", { class: "kind-label" }, t(r.type === "learning" ? "search.learning" : "search.task")),
    h("h2", {}, h("a", { href }, r.title)),
    h("p", {}, highlighted(r.snippet)),
    h("div", { class: "meta" }, r.ticket ? h("span", { class: "ticket" }, r.ticket) : null, r.repo ? h("span", {}, r.repo) : null, time(r.date), r.techs ? h("span", {}, r.techs) : null));
}

export async function techListView({ session, signal }) {
  const data = await api("tech", { signal });
  const owner = session.role === "owner";
  const fresh = data.technologies.filter((x) => x.is_new);
  const dialog = owner ? mergeDialog(data.technologies) : null;
  const origins = originsDialog();

  const review = owner && fresh.length ? h("section", { class: "review", "aria-labelledby": "review-h" },
    h("h2", { id: "review-h" }, t("tech.review.title")),
    h("p", { class: "hint" }, t("tech.review.lead")),
    h("div", { class: "cards" }, fresh.map((x) => h("div", { class: "card" },
      h("div", {}, h("h3", {}, h("a", { href: `/tech/${x.id}` }, x.name)), h("div", { class: "meta" }, x.kind, " · ", t("task.learnings", { n: x.learnings }))),
      h("div", { class: "actions" },
        h("button", { type: "button", class: "small", onclick: () => keep(x.name) }, t("tech.keep")),
        h("button", { type: "button", class: "small", onclick: () => dialog.open(x.name) }, t("tech.merge")),
        origins.button(x),
        notTechAction(x, () => navigate("/tech", { replace: true }))))))) : null;

  async function keep(name) {
    await api("tech/review", { method: "POST", body: { name } });
    announce(t("reviewed", { name }));
    navigate("/tech", { replace: true });
  }

  const rows = data.technologies.map((x) => h("tr", {},
    h("td", {}, h("a", { href: `/tech/${x.id}` }, x.name), x.is_new ? h("span", { class: "chip new" }, "new") : null,
      x.aliases.length ? h("div", { class: "aliases" }, t("tech.aka", { aliases: x.aliases.slice(0, 4).join(", ") })) : null),
    h("td", {}, x.kind), h("td", { class: "num" }, x.tasks), h("td", { class: "num" }, x.learnings), h("td", { class: "origins-cell" }, origins.button(x))));

  return h("div", {},
    pageHead(t("tech.title"), h("p", {}, t("tech.lead"))),
    review,
    rows.length ? h("div", { class: "table-wrap" }, h("table", { class: "tech-table" },
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, t("tech.col.name")), h("th", { scope: "col" }, t("tech.col.kind")),
        h("th", { scope: "col", class: "num" }, t("tech.col.tasks")), h("th", { scope: "col", class: "num" }, t("tech.col.learnings")),
        h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, t("tech.col.origins"))))),
      h("tbody", {}, rows))) : h("p", { class: "empty" }, t("tech.empty")),
    dialog?.el,
    origins.el);
}

function mergeDialog(techs) {
  let source = "";
  const title = h("h1", { id: "merge-title" });
  const hint = h("p", { class: "hint", id: "merge-hint" });
  const select = h("select", { name: "into", required: true, "aria-describedby": "merge-hint" });
  const el = h("dialog", { "aria-labelledby": "merge-title", closedby: "any" },
    h("form", { method: "dialog" }, title,
      h("label", {}, t("merge.into"), select), hint,
      h("div", { class: "row" },
        h("button", { value: "cancel", formnovalidate: true, autofocus: true }, t("merge.cancel")),
        h("button", { value: "merge", class: "primary" }, t("merge.confirm")))));
  el.addEventListener("close", async () => {
    const choice = el.returnValue;
    el.returnValue = "";
    if (choice !== "merge" || !select.value) return;
    const result = await api("tech/merge", { method: "POST", body: { from: source, into: select.value } });
    announce(t("merge.done", result));
    navigate("/tech", { replace: true });
  });
  return {
    el,
    open(name) {
      source = name;
      title.textContent = t("merge.title", { name });
      hint.textContent = t("merge.hint", { name });
      select.replaceChildren(...techs.filter((x) => x.name !== name).map((x) => h("option", { value: x.name }, x.name)));
      el.showModal();
    },
  };
}

const rerender = () => navigate(location.href, { replace: true });

export async function techView({ params, query, signal, session }) {
  const owner = session.role === "owner";
  const year = query.get("year");
  const x = await api(`tech/${params[0]}${year ? `?year=${year}` : ""}`, { signal });
  const origins = originsDialog();
  const filters = x.years.length > 1 ? h("nav", { class: "filters", "aria-label": "Year" },
    h("a", { href: `/tech/${x.id}`, "aria-current": year ? "false" : "true" }, t("tech.year.all")),
    x.years.map((y) => h("a", { href: `/tech/${x.id}?year=${y}`, "aria-current": String(y) === year ? "true" : "false" }, y))) : null;
  return h("div", {},
    pageHead(x.name, h("p", {}, [x.kind, x.parent ? t("tech.parent", { parent: x.parent }) : null, x.aliases.length ? t("tech.aka", { aliases: x.aliases.join(", ") }) : null].filter(Boolean).join(" · ")),
      h("div", { class: "card-actions" }, origins.button(x),
        owner ? notTechAction({ name: x.name, ...x.counts }, () => navigate("/tech", { replace: true })) : null)),
    filters,
    h("section", { "aria-labelledby": "l-h" }, h("h2", { id: "l-h" }, t("tech.detail.learnings")),
      x.learnings.length ? h("div", { class: "cards" }, x.learnings.map((l) => learningCard(l, { owner, onChange: rerender }))) : h("p", { class: "hint" }, t("tech.detail.none.learnings"))),
    h("section", { "aria-labelledby": "t-h" }, h("h2", { id: "t-h" }, t("tech.detail.tasks")),
      x.tasks.length ? h("div", { class: "cards" }, x.tasks.map((task) => taskCard(task))) : h("p", { class: "hint" }, t("tech.detail.none.tasks"))),
    origins.el);
}

export async function taskView({ params, signal, session }) {
  const owner = session.role === "owner";
  const x = await api(`task/${params[0]}`, { signal });
  const block = (key, text) => (text ? h("section", { class: "prose" }, h("h2", {}, t(key)), h("p", {}, text)) : null);
  const when = x.first_at && x.first_at.slice(0, 10) !== x.last_at?.slice(0, 10)
    ? t("task.when", { first: fmtDate(x.first_at), last: fmtDate(x.last_at) }) : fmtDate(x.last_at);
  return h("div", {},
    h("div", { class: "page-head" }, h("div", {},
      h("h1", {}, x.title),
      h("div", { class: "meta" }, x.ticket ? h("span", { class: "ticket" }, x.ticket) : null, h("span", {}, x.repo), h("span", {}, when)))),
    h("div", { class: "task-body" },
      techChips(x.techs),
      block("task.summary", x.summary),
      block("task.problem", x.problem),
      block("task.solution", x.solution),
      x.learnings.length ? h("section", {}, h("h2", {}, t("task.learnings.title")), h("div", { class: "cards" }, x.learnings.map((l) => learningCard(l, { showTask: false, owner, onChange: rerender })))) : null,
      h("section", {}, h("h2", {}, t("task.sources")),
        h("ul", { class: "sources" }, x.sources.map((s) => h("li", {},
          h("a", { href: s.url, rel: "noreferrer" }, s.kind === "pr" ? `${s.repo}#${s.ref}` : `${s.repo}@${s.ref.slice(0, 7)}`),
          s.title && s.title !== x.title ? h("span", {}, s.title) : null,
          s.branch ? h("span", { class: "hint" }, `→ ${s.branch}`) : null,
          time(s.merged_at),
          s.additions != null ? h("span", { class: "diff" }, h("span", { class: "add" }, `+${s.additions}`), " ", h("span", { class: "del" }, `−${s.deletions}`)) : null,
          // the same PR or commit also recorded for other tickets
          s.tasks?.length ? h("span", { class: "also" }, t("task.source.also"), " ",
            s.tasks.map((o, i) => [i ? ", " : "", h("a", { href: `/task/${o.id}` }, o.ticket ?? o.title)])) : null)))),
      x.keywords.length ? h("p", { class: "hint" }, `${t("task.keywords")}: ${x.keywords.join(", ")}`) : null));
}

export function notFoundView() {
  return h("div", {}, h("h1", {}, t("error.notfound")));
}
