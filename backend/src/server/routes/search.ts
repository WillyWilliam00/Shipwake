import { searchQuerySchema } from "@shipwake/shared";
import { Hono } from "hono";
import { search } from "../../services/search.ts";
import { validate, type AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

/** Full-text search over tasks and learnings (readers too). Snippets mark matches with \u0002 … \u0003. */
export const searchRoutes = (state: AppState) =>
  new Hono<AppEnv>().get("/search", validate("query", searchQuerySchema), (c) => {
    const { q, tech, limit } = c.req.valid("query");
    const results = q ? search(state.db, q, { limit, ...(tech ? { techId: tech } : {}) }) : [];
    return c.json({ query: q, results });
  });
