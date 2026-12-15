// Copying text. The Clipboard API exists only in secure contexts (https: or localhost); devlog is often opened
// over plain http from another device (http://<tailscale-name>:8790), where navigator.clipboard is undefined.
// No imports, so the tests can run it with a fake document.

/**
 * Copy with the deprecated document.execCommand("copy") through a hidden textarea. It must run synchronously
 * inside the click handler (user activation), so copyText calls it before any await when the API is missing.
 */
export function legacyCopy(text, doc = globalThis.document) {
  if (!doc?.body || typeof doc.execCommand !== "function") return false;
  const previousFocus = doc.activeElement;
  const field = doc.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.setAttribute("aria-hidden", "true");
  field.style.cssText = "position:fixed;inset-block-start:0;inset-inline-start:0;opacity:0;pointer-events:none";
  doc.body.append(field);
  field.select();
  try {
    return doc.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    field.remove();
    // selecting the temporary field moves focus; give it back even if copying failed
    previousFocus?.focus?.({ preventScroll: true });
  }
}

/** true when the text reached the clipboard: the Clipboard API first, then execCommand. */
export async function copyText(text, { navigator: nav = globalThis.navigator, document: doc = globalThis.document } = {}) {
  if (typeof nav?.clipboard?.writeText === "function") {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // permission denied or not focused: try the old way (the click's user activation is still valid)
    }
  }
  return legacyCopy(text, doc);
}
