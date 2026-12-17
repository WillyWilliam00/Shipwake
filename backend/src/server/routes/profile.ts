import { activityFilterSchema, dayParamSchema, heatmapQuerySchema, periodQuerySchema } from "@shipwake/shared";
import { Hono } from "hono";
import { dayWork, heatmap } from "../../services/heatmap.ts";
import { profile } from "../../services/profile.ts";
import { validate, type AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

/** "Your profile" over a period and the activity heatmap (readers too). */
export const profileRoutes = (state: AppState) =>
  new Hono<AppEnv>()
    .get("/profile", validate("query", periodQuerySchema), (c) => c.json(profile(state.db, c.req.valid("query"))))
    // one cell per day; `by` tasks worked on or PRs and commits; filters: repo, tech (id)
    .get("/activity/heatmap", validate("query", heatmapQuerySchema), (c) =>
      c.json(heatmap(state.db, c.req.valid("query"))),
    )
    // what was done that day: the tasks with their PRs and commits of the day
    .get("/activity/days/:date", validate("param", dayParamSchema), validate("query", activityFilterSchema), (c) =>
      c.json(dayWork(state.db, c.req.valid("param").date, c.req.valid("query"))),
    );
