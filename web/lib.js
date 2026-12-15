// Small helpers shared by the views: DOM building, API calls, i18n, formatting.
import { copyText } from "./clipboard.js";
import { t } from "./i18n.js";

export { t };

/** h("a", {href: "/x", class: "y"}, "text", child) -> element. Strings become text nodes (never HTML). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === false || value == null) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "dataset") Object.assign(el.dataset, value);
    else el.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const res = await fetch(`/api/${path}`, {
    method,
    signal,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || res.statusText);
  return data;
}

/** Search snippets come with \x02 … \x03 around matches: escape everything, then mark the matches. */
export function highlighted(snippet) {
  const span = h("span");
  for (const [i, part] of (snippet || "").split(/[\x02\x03]/).entries()) {
    span.append(i % 2 ? h("mark", {}, part) : part);
  }
  return span;
}

const dateFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });

export function fmtDate(iso, short = false) {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.valueOf()) ? iso : (short ? shortFmt : dateFmt).format(d);
}

export function time(iso, short = false) {
  return iso ? h("time", { datetime: iso }, fmtDate(iso, short)) : null;
}

export function announce(message) {
  const region = document.getElementById("announcer");
  region.textContent = "";
  setTimeout(() => (region.textContent = message), 50);
}

export function techChips(techs) {
  if (!techs?.length) return null;
  return h("ul", { class: "chips" }, techs.map((x) => h("li", {}, h("a", { class: "chip", href: `/tech/${x.id}` }, x.name))));
}

export function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export function pageHead(title, ...extra) {
  return h("div", { class: "page-head" }, h("h1", {}, title), ...extra);
}

const copyTimers = new WeakMap();

/**
 * A value with a Copy button. Copies with the Clipboard API or, on plain http where it does not exist, with
 * execCommand; if both fail, selects the text and says so visibly, so the user can press Ctrl+C / ⌘C.
 * The status line is both the visible feedback and the live region.
 */
export function copyable(text) {
  const code = h("code", {}, text);
  const button = h("button", { type: "button", class: "small" }, t("copy.button"));
  const status = h("div", { class: "copy-status", role: "status" }); // not a <p>: `.panel p:empty` hides those, and a hidden live region is not announced
  button.addEventListener("click", async () => {
    clearTimeout(copyTimers.get(button));
    const ok = await copyText(text);
    if (!ok) getSelection()?.selectAllChildren(code);
    button.textContent = t(ok ? "copy.done" : "copy.button");
    status.classList.toggle("failed", !ok);
    status.textContent = "";
    requestAnimationFrame(() => (status.textContent = t(ok ? "copy.done" : "copy.selected")));
    copyTimers.set(button, setTimeout(() => {
      button.textContent = t("copy.button");
      status.textContent = "";
    }, ok ? 2000 : 15000));
  });
  return h("div", { class: "copy-wrap" }, h("div", { class: "copy" }, code, button), status);
}
