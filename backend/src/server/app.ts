import { Hono } from "hono";
import { guard, onError, fail, type AppEnv } from "./http.ts";
import { activityRoutes } from "./routes/activity.ts";
import { healthRoutes } from "./routes/health.ts";
import { meRoutes } from "./routes/me.ts";
import { profileRoutes } from "./routes/profile.ts";
import { repoRoutes } from "./routes/repos.ts";
import { searchRoutes } from "./routes/search.ts";
import { setupRoutes } from "./routes/setup.ts";
import { taskRoutes } from "./routes/tasks.ts";
import { techRoutes } from "./routes/tech.ts";
import type { AppState } from "./state.ts";

/** The HTTP API. Routes are chained so that `AppType` carries every route's types to the `hc` client. */
export function createApp(state: AppState) {
  return new Hono<AppEnv>()
    .basePath("/api")
    .use(guard(state))
    .route("/", activityRoutes(state))
    .route("/health", healthRoutes)
    .route("/", meRoutes(state))
    .route("/", taskRoutes(state))
    .route("/", searchRoutes(state))
    .route("/", profileRoutes(state))
    .route("/technologies", techRoutes(state))
    .route("/repos", repoRoutes(state))
    .route("/", setupRoutes(state))
    .notFound((c) => fail(c, "not_found", "not found"))
    .onError(onError);
}

export type AppType = ReturnType<typeof createApp>;
