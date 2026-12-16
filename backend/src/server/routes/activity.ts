import { Hono } from "hono";
import { activity } from "../../services/activity.ts";
import type { AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

/**
 * Live progress by polling (readers too): the queue, the latest collection, and per-area change counters so the UI
 * refetches only what moved. Cheap: a few small queries, no state kept between calls.
 */
export const activityRoutes = (state: AppState) =>
  new Hono<AppEnv>().get("/activity", (c) => c.json(activity(state.db)));
