import type { Kind } from "@shipwake/shared";

// Kept apart from the table so that the route's search validation does not pull TanStack Table into the main bundle.
export const SORT_COLUMNS = ["name", "kind", "tasks", "learnings"] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];

/** The table's state, kept in the address so a filtered, sorted view can be shared and survives reloads. */
export interface TechTableView {
  sort: SortColumn;
  desc: boolean;
  kind?: Kind | undefined;
  name?: string | undefined;
}
