// Setup wizard (first run, /setup) and Settings (/settings): the same seven steps.
import { announce, api, copyable, h, t } from "./lib.js";
import { navigate } from "./app.js";
import { ignoredTechs, repoApprovals } from "./owner.js";

const STEPS = ["requirements", "account", "repos", "branches", "skills", "history"];

export async function setupView({ query, url, session, signal }) {
  if (session.role !== "owner") return h("div", {}, h("h1", {}, t("error.notfound")));
  const data = await api("setup", { signal });
  const base = url.pathname; // /setup or /settings
  const step = Math.min(Math.max(Number(query.get("step") || 1), 1), STEPS.length);
  const go = (n) => navigate(`${base}?step=${n}`);
  const saveConfig = async (patch) => {
    const r = await api("config", { method: "PUT", body: patch });
    Object.assign(data.config, r.config);
    announce(t("setup.saved"));
  };
  const refresh = () => navigate(`${base}?step=${step}`, { replace: true });
  const ctx = { data, saveConfig, go, step, session, refresh };

  const nav = h("nav", { "aria-label": t(base === "/setup" ? "setup.title" : "settings.title") },
    h("ol", { class: "steps" }, STEPS.map((id, i) => h("li", {},
      h("a", { href: `${base}?step=${i + 1}`, "aria-current": i + 1 === step ? "step" : false, class: i + 1 < step ? "done" : "" },
        h("span", { class: "n" }, i + 1), t(`setup.step.${id}`))))));

  const panel = await STEP_VIEWS[STEPS[step - 1]](ctx);
  const isLast = step === STEPS.length;
  const footer = h("div", { class: "wizard-nav" },
    step > 1 ? h("a", { class: "button", href: `${base}?step=${step - 1}` }, t("setup.back")) : h("span"),
    isLast
      ? h("button", { type: "button", class: "primary", onclick: async () => { await saveConfig({ setup_done: true }); navigate("/"); } }, t("setup.finish"))
      : h("a", { class: "button primary", href: `${base}?step=${step + 1}` }, t("setup.next")));

  // Settings only: names marked "Not a technology", with Undo
  const ignored = base === "/settings" ? await ignoredTechs({ signal }) : null;
  return h("div", {},
    h("h1", {}, t(base === "/setup" ? "setup.title" : "settings.title")),
    session.demo ? h("p", { class: "hint" }, t("setup.demo")) : null,
    h("div", { class: "wizard" }, nav, h("div", { class: "panel-wrap" }, panel, footer)),
    ignored);
}

function panel(titleKey, leadKey, ...children) {
  return h("section", { class: "panel", "aria-labelledby": "panel-title" },
    h("h2", { id: "panel-title" }, t(titleKey)), leadKey ? h("p", { class: "lead" }, t(leadKey)) : null, ...children);
}

/** Editable list of strings shown as removable chips. */
function chipEditor({ items, label, hint, onChange, placeholder = "" }) {
  const list = h("ul", { class: "chips" });
  const input = h("input", { type: "text", placeholder, "aria-describedby": hint ? `${label}-hint` : false });
  const draw = () => list.replaceChildren(...items.map((x, i) => h("li", { class: "chip" }, x,
    h("button", { type: "button", "aria-label": t("setup.remove", { name: x }), onclick: () => { items.splice(i, 1); draw(); onChange(items); } }, "×"))));
  draw();
  const form = h("form", { class: "inline-form", onsubmit: (e) => {
    e.preventDefault();
    const value = input.value.trim();
    if (value && !items.includes(value)) {
      items.push(value);
      draw();
      onChange(items);
    }
    input.value = "";
  } }, h("label", { class: "visually-hidden" }, label, input), input, h("button", { type: "submit" }, t("setup.add")));
  return h("div", { class: "chip-editor" }, h("h3", {}, label), hint ? h("p", { class: "hint", id: `${label}-hint` }, hint) : null, list, form);
}

const STEP_VIEWS = {
  requirements({ data, go, step }) {
    const icon = (c) => (c.ok ? h("span", { class: "icon ok", "aria-label": "ok" }, "✓") : h("span", { class: `icon ${c.required ? "bad" : "warn"}`, "aria-label": "missing" }, c.required ? "✕" : "!"));
    return panel("setup.step.requirements", "setup.req.lead",
      h("div", { class: "checks" }, data.requirements.map((c) => h("div", { class: "check" },
        icon(c), h("div", {}, h("strong", {}, t(`setup.req.${c.id}`)), h("div", { class: "detail" }, c.detail)),
        c.fix ? h("div", { class: "fix" }, copyable(c.fix)) : null))),
      h("p", {}, h("button", { type: "button", onclick: () => go(step) }, t("setup.checkAgain"))));
  },

  account({ data, saveConfig }) {
    const choices = data.accounts.map((a) => h("label", {},
      h("input", { type: "radio", name: "account", value: a.login, checked: data.config.github_user === a.login, onchange: () => saveConfig({ github_user: a.login }) }),
      a.login, a.active ? h("span", { class: "hint" }, `(${t("setup.account.active")})`) : null));
    const others = h("div", { class: "choice" }, ["read", "none"].map((v) => h("label", {},
      h("input", { type: "radio", name: "others", value: v, checked: data.config.others === v, onchange: () => saveConfig({ others: v }) }),
      t(`setup.account.others.${v}`))));
    return panel("setup.step.account", "setup.account.lead",
      h("fieldset", { class: "accounts" }, h("legend", { class: "visually-hidden" }, t("setup.step.account")), choices),
      h("fieldset", {}, h("legend", {}, t("setup.account.others")),
        data.network === "local" ? h("p", { class: "hint" }, t("setup.account.others.local")) : null, others));
  },

  async repos({ data, saveConfig, refresh }) {
    const cfg = data.config;
    const known = await api("repos");
    // a decision can change the config (exclusions, additions): render the step again with the saved config
    const approvals = repoApprovals(known.repos, { heading: "h3", onDone: refresh });
    const list = h("ul", { class: "repo-list" });
    const status = h("p", { class: "hint", role: "status" });
    const months = 12;
    async function find() {
      status.textContent = t("setup.repos.finding");
      try {
        const r = await api("setup/discover", { method: "POST", body: { months } });
        status.textContent = "";
        list.replaceChildren(...r.repos.map((repo) => h("li", { class: repo.excluded ? "excluded" : "" },
          h("span", { class: "name" }, repo.name),
          h("span", { class: "counts" }, t("setup.repos.counts", { prs: repo.prs, commits: repo.commits })),
          h("button", { type: "button", class: "small", onclick: () => toggle(repo) }, t(repo.excluded ? "setup.repos.include" : "setup.repos.exclude")))));
      } catch (e) {
        status.textContent = e.message;
      }
    }
    async function toggle(repo) {
      if (repo.excluded) {
        cfg.exclude_repos = cfg.exclude_repos.filter((p) => p !== repo.name);
        if (cfg.exclude_owners.includes(repo.name.split("/")[0])) cfg.include_repos = [...cfg.include_repos, repo.name];
      } else {
        cfg.include_repos = cfg.include_repos.filter((p) => p !== repo.name);
        cfg.exclude_repos = [...cfg.exclude_repos, repo.name];
      }
      await saveConfig({ exclude_repos: cfg.exclude_repos, include_repos: cfg.include_repos });
      refresh();
    }
    const exclusions = [...cfg.exclude_owners, ...cfg.exclude_repos];
    const excl = chipEditor({
      items: exclusions, label: t("setup.repos.exclusions"), hint: t("setup.repos.excludeOwner.hint"), placeholder: "acme  or  acme/legacy-*",
      onChange: async (items) => {
        await saveConfig({ exclude_owners: items.filter((x) => !x.includes("/")), exclude_repos: items.filter((x) => x.includes("/")) });
        find();
      },
    });
    const adds = chipEditor({
      items: [...cfg.include_repos], label: t("setup.repos.additions"), hint: t("setup.repos.add.hint"), placeholder: "owner/name",
      onChange: async (items) => { await saveConfig({ include_repos: items }); find(); },
    });
    if (cfg.github_user) queueMicrotask(find); // results are cached on the server for a few minutes
    return panel("setup.step.repos", "setup.repos.lead",
      approvals,
      h("p", {}, h("button", { type: "button", class: "primary", onclick: find }, t("setup.repos.find"))), status, list, excl, adds);
  },

  branches({ data, saveConfig }) {
    return panel("setup.step.branches", "setup.branches.lead",
      chipEditor({ items: [...data.config.branches], label: t("setup.branches.add"), onChange: (items) => saveConfig({ branches: items }), placeholder: "release" }));
  },

  skills({ data, saveConfig, go, step }) {
    const mark = (ok) => h("span", { class: ok ? "status-ok" : "status-bad" }, ok ? "✓ " : "✕ ");
    const agents = data.skills.agents.length
      ? h("ul", { class: "repo-list" }, data.skills.agents.map((a) => h("li", {}, h("span", {}, a.name), h("span", { class: "counts" }, a.how))))
      : h("p", { class: "hint" }, t("setup.skills.noAgents"));
    const folders = data.skills.targets.map((tg) => {
      const states = Object.entries(tg.skills);
      const ok = states.every(([, s]) => s === "current");
      return h("li", {}, h("span", {}, mark(ok), h("code", {}, tg.dir)),
        h("span", { class: "counts" }, ok ? t("setup.skills.installed") : states.filter(([, s]) => s !== "current").map(([n, s]) => `${n}: ${t(`setup.skills.state.${s}`)}`).join(", ")));
    });
    const linkOk = data.link.linked && data.link.on_path;
    const custom = chipEditor({
      items: [...data.config.skills_dirs], label: t("setup.skills.custom"), hint: t("setup.skills.custom.hint"), placeholder: "~/my-agent/skills",
      onChange: async (items) => { await saveConfig({ skills_dirs: items }); go(step); },
    });
    const status = h("p", { class: "hint", role: "status" });
    return panel("setup.step.skills", "setup.skills.lead",
      h("h3", {}, t("setup.skills.agents")), agents,
      h("h3", {}, t("setup.skills.folders")),
      h("ul", { class: "repo-list" }, folders,
        h("li", {}, h("span", {}, mark(linkOk), h("code", {}, "devlog"), ` → ${data.link.path}`))),
      data.skills.conflicts.length ? h("p", { class: "error" }, t("setup.skills.conflicts", { paths: data.skills.conflicts.map((c) => c.path).join(", ") })) : null,
      h("p", { class: "choice" },
        h("button", { type: "button", class: "primary", onclick: async () => {
          try {
            await api("skills/install", { method: "POST", body: {} });
            await api("link", { method: "POST", body: {} });
            go(step);
          } catch (e) {
            status.textContent = e.message;
          }
        } }, t("setup.skills.install"))),
      status,
      custom);
  },

  history({ data }) {
    let months = 6;
    const progress = h("progress", { max: 100, value: 0, hidden: true });
    const status = h("p", { class: "hint", role: "status" });
    const counts = h("p", {});
    const showCounts = (q) => {
      const total = q.pending + q.done + q.skipped;
      counts.textContent = t("setup.history.progress", q);
      progress.hidden = !total;
      progress.max = total || 1;
      progress.value = q.done + q.skipped;
    };
    showCounts(data.queue);
    let timer;
    async function poll() {
      const r = await api("collect/status");
      showCounts(r.queue);
      const job = r.job;
      if (job.running) status.textContent = t("setup.history.collecting", { repos: job.repos_done });
      else if (job.result) status.textContent = t("setup.history.collected", job.result);
      if (job.errors?.length) status.textContent += ` ${job.errors.map((e) => `${e.repo ?? ""} ${e.error}`).join("; ")}`;
      // keep following the queue while the agent works through it
      if (document.contains(counts)) timer = setTimeout(poll, job.running ? 1500 : 5000);
    }
    queueMicrotask(poll);
    const choice = h("div", { class: "choice", role: "radiogroup", "aria-label": t("setup.step.history") }, [3, 6, 12].map((n) => h("label", {},
      h("input", { type: "radio", name: "months", value: n, checked: n === months, onchange: () => (months = n) }), t("setup.history.months", { n }))));
    return panel("setup.step.history", "setup.history.lead",
      choice,
      h("p", {}, h("button", { type: "button", class: "primary", onclick: async () => {
        clearTimeout(timer);
        try {
          await api("collect", { method: "POST", body: { months } });
        } catch (e) {
          status.textContent = e.message;
        }
        poll();
      } }, t("setup.history.queue"))),
      status,
      h("p", {}, t("setup.history.paste")),
      copyable(t("setup.history.prompt")),
      counts, progress,
      h("h3", {}, t("setup.urls.title")),
      h("p", { class: "hint" }, t(data.network === "local" ? "setup.urls.lead.local" : "setup.urls.lead")),
      h("div", { class: "checks" }, data.urls.map((u) => copyable(u))));
  },
};
