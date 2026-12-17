import {
  KINDS,
  periodQuerySchema,
  techDetailQuerySchema,
  techIgnoreSchema,
  techListQuerySchema,
  techMergeSchema,
  techReviewSchema,
} from "@shipwake/shared";
import { Hono } from "hono";
import { z } from "zod";
import { techProfile } from "../../services/profile.ts";
import { techDetail, techOrigins } from "../../services/tech-pages.ts";
import {
  deleteTech,
  ignoreTech,
  listIgnored,
  listTechs,
  markReviewed,
  merge,
  unignoreTech,
} from "../../services/techs.ts";
import { ownerOnly, validate, type AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";
import { idParam } from "./tasks.ts";

/** Technologies: lists and pages for readers too; review, merge, delete and "Not a technology" for the owner. */
export const techRoutes = (state: AppState) =>
  new Hono<AppEnv>()
    .get("/", validate("query", techListQuerySchema), (c) =>
      c.json({ technologies: listTechs(state.db, { onlyNew: c.req.valid("query").new === "1" }), kinds: [...KINDS] }),
    )
    // "Not a technology": names that `shipwake add` drops
    .get("/ignored", ownerOnly, (c) => c.json({ ignored: listIgnored(state.db) }))
    .post("/ignored", ownerOnly, validate("json", techIgnoreSchema), (c) =>
      c.json(ignoreTech(state.db, c.req.valid("json").name)),
    )
    .delete("/ignored/:name", ownerOnly, validate("param", z.object({ name: z.string().min(1) })), (c) =>
      c.json(unignoreTech(state.db, c.req.valid("param").name)),
    )
    .get("/:id", validate("param", idParam), validate("query", techDetailQuerySchema), (c) =>
      c.json(techDetail(state.db, c.req.valid("param").id, c.req.valid("query").year)),
    )
    // "Where from?": the tasks and learnings tagged with it, with their PRs and commits
    .get("/:id/sources", validate("param", idParam), (c) => c.json(techOrigins(state.db, c.req.valid("param").id)))
    // its profile over a period: first and last use, tasks per month, technologies used with it
    .get("/:id/usage", validate("param", idParam), validate("query", periodQuerySchema), (c) =>
      c.json(techProfile(state.db, c.req.valid("param").id, c.req.valid("query"))),
    )
    .post("/:id/review", ownerOnly, validate("param", idParam), validate("json", techReviewSchema), (c) =>
      c.json(markReviewed(state.db, c.req.valid("param").id, c.req.valid("json").kind)),
    )
    .post("/:id/merge", ownerOnly, validate("param", idParam), validate("json", techMergeSchema), (c) =>
      c.json(merge(state.db, c.req.valid("param").id, c.req.valid("json").into)),
    )
    // only once nothing uses it
    .delete("/:id", ownerOnly, validate("param", idParam), (c) =>
      c.json(deleteTech(state.db, c.req.valid("param").id)),
    );
