import { Hono } from "hono";
import { healthRoutes } from "./routes/health.ts";

/** The HTTP API. Routes are chained so that `AppType` carries every route's types to the `hc` client. */
export function createApp() {
  return new Hono().basePath("/api").route("/health", healthRoutes);
}

export type AppType = ReturnType<typeof createApp>;
