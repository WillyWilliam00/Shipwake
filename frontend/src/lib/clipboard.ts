// Copying text. The Clipboard API exists only in secure contexts (https: or localhost); Shipwake is often opened over
// plain http from another device (http://<tailscale-name>:8790), where navigator.clipboard is undefined.

/**
 * Copy with the deprecated document.execCommand("copy") through a hidden textarea. It must run synchronously inside
 * the click handler (user activation), so copyText calls it before any await when the API is missing.
 */
function legacyCopy(text: string, doc: Document = document): boolean {
  if (typeof doc.execCommand !== "function") return false;
  const previousFocus = doc.activeElement as HTMLElement | null;
  const field = doc.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.setAttribute("aria-hidden", "true");
  field.className = "fixed top-0 left-0 opacity-0 pointer-events-none";
  doc.body.append(field);
  field.select();
  try {
    return doc.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    // selecting the temporary field moves focus; give it back even if copying failed
    previousFocus?.focus({ preventScroll: true });
  }
}

/** True when the text reached the clipboard: the Clipboard API first, then execCommand. */
export async function copyText(text: string): Promise<boolean> {
  // optional: undefined outside secure contexts, whatever the DOM types say
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // permission denied or not focused: try the old way (the click's user activation is still valid)
    }
  }
  return legacyCopy(text);
}
