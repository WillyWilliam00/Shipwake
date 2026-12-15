// devlog web UI: a tiny router over the History API. Each view renders into <main>; navigation
// uses view transitions where supported and moves focus to the new page heading.
import { api, h, t } from "./lib.js";
import { translateDom } from "./i18n.js";
import * as views from "./views.js";
import { setupView } from "./setup.js";
import { repoApprovals } from "./owner.js";

/** @type {{role: string, version: string, version_label: string, channel: string, demo: boolean, setup_done: boolean, stats: Record<string, number>}} */
export const session = { role: "reader", version: "", version_label: "", channel: "release", demo: false, setup_done: true, stats: {} };

const routes = [
  [/^\/$/, views.homeView, "home"],
  [/^\/search$/, views.searchView, "search"],
  [/^\/tech$/, views.techListView, "tech"],
  [/^\/tech\/(\d+)$/, views.techView, "tech"],
  [/^\/task\/(\d+)$/, views.taskView, "home"],
  [/^\/setup$/, setupView, "settings"],
  [/^\/settings$/, setupView, "settings"],
];

let controller;

async function render(url, { focus = true } = {}) {
  const main = document.getElementById("main");
  let match = null;
  const [, view, section] = routes.find(([re]) => (match = url.pathname.match(re))) ?? [null, views.notFoundView, ""];
  controller?.abort();
  controller = new AbortController();
  for (const a of document.querySelectorAll("[data-nav]")) {
    if (a.dataset.nav === section) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  let content;
  try {
    content = await view({ params: match?.slice(1) ?? [], query: url.searchParams, url, session, signal: controller.signal });
  } catch (e) {
    if (e.name === "AbortError") return;
    content = h("div", {}, h("h1", {}, t("error.load", { message: e.message })));
  }
  const swap = () => main.replaceChildren(content);
  if (document.startViewTransition && focus && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    await document.startViewTransition(swap).updateCallbackDone;
  } else swap();
  if (session.role === "owner") refreshRepoNotice(url);
  const title = main.querySelector("h1")?.textContent;
  document.title = title ? `${title} · devlog` : "devlog";
  if (focus) {
    const heading = main.querySelector("h1");
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    window.scrollTo({ top: 0 });
  }
}

/** Navigate inside the app. `replace` keeps history clean for live-search keystrokes. */
export function navigate(href, { replace = false, rerender = true } = {}) {
  const url = new URL(href, location.href);
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
  if (rerender) return render(url);
}

document.addEventListener("click", (event) => {
  const a = event.target.closest("a[href]");
  if (!a || a.target || a.hasAttribute("download") || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = new URL(a.href);
  if (url.origin !== location.origin || url.pathname.startsWith("/static/") || url.pathname.startsWith("/api/")) return;
  event.preventDefault();
  if (url.href !== location.href) navigate(url.href);
});

addEventListener("popstate", () => render(new URL(location.href)));

async function boot() {
  translateDom();
  try {
    Object.assign(session, await api("me"));
  } catch (e) {
    document.getElementById("main").replaceChildren(h("h1", {}, t("error.load", { message: e.message })));
    return;
  }
  const owner = session.role === "owner";
  for (const el of document.querySelectorAll("[data-owner]")) el.hidden = !owner;
  // e.g. "devlog 0.2.0 (release)" or "devlog 0.2.0 (dev, main)"
  document.getElementById("version").textContent = `devlog ${session.version_label || session.version}`;
  document.getElementById("whoami").textContent = session.demo ? t("footer.demo") : t(owner ? "footer.owner" : "footer.reader");
  if (owner && !session.setup_done && !session.demo && location.pathname === "/") history.replaceState(null, "", "/setup");
  await render(new URL(location.href), { focus: false });
  if (owner) showNotices();
}

/**
 * Owner only, on every page: new repositories found by collect wait for a decision. Hidden on
 * Settings › Repositories, which shows the same list itself.
 */
export async function refreshRepoNotice(url = new URL(location.href)) {
  const box = document.getElementById("repo-notice");
  const onReposStep = /^\/(setup|settings)$/.test(url.pathname) && url.searchParams.get("step") === "3";
  let repos = [];
  try {
    if (!onReposStep) repos = (await api("repos")).repos;
  } catch {
    /* the notice is a convenience: never break the page for it */
  }
  const content = repoApprovals(repos, { heading: "strong", onDone: () => { if (!box.querySelector("li")) box.hidden = true; } });
  box.replaceChildren(...(content ? [content] : []));
  box.hidden = !content;
}

async function showNotices() {
  const box = document.getElementById("notice");
  try {
    const update = await api("update");
    if (update.available) {
      box.replaceChildren(t(update.reason === "not-at-tag" ? "notice.update.tag" : "notice.update", { latest: update.latest, current: update.current }), " ", h("code", {}, "devlog update"));
      box.hidden = false;
    }
  } catch {
    /* offline: no notice */
  }
}

boot();
