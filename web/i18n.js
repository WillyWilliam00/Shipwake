// Minimal i18n: t("key", {param}) with {param} placeholders. The locale is picked from the browser
// among the bundled ones; English is the fallback for missing keys.
import en from "./i18n/en.js";

const locales = { en };
const lang = (navigator.languages || [navigator.language]).map((l) => l.slice(0, 2)).find((l) => l in locales) || "en";
const messages = { ...en, ...locales[lang] };
document.documentElement.lang = lang;

export function t(key, params = {}) {
  const text = messages[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => (name in params ? String(params[name]) : `{${name}}`));
}

export function translateDom(root = document) {
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
}
