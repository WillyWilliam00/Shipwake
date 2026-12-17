// Shared by `task edit` and `learning edit`.
import type { EditResult } from "@shipwake/shared";
import { UsageError } from "../run.ts";

export function editText(kind: string, r: EditResult): string {
  if (r.action === "unchanged") return `${kind} ${r.id} unchanged`;
  const fresh = r.new_technologies.length ? `; new technologies to review: ${r.new_technologies.join(", ")}` : "";
  return `updated ${kind} ${r.id}: ${r.changed.join(", ")}${fresh}`;
}

/** At least one option must change something. */
export function requireChange(values: unknown[]): void {
  const changes = values.some((v) => (Array.isArray(v) ? v.length > 0 : v !== undefined));
  if (!changes) throw new UsageError("nothing to change: pass at least one option (see shipwake --help)");
}
