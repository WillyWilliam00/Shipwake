import { periodQuerySchema } from "@devlog/shared";
import { Hono } from "hono";
import { profile } from "../../services/profile.ts";
import { validate, type AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

/** "Your profile" over a period (readers too): totals, technologies and their trend, repositories, kind of work. */
export const profileRoutes = (state: AppState) =>
  new Hono<AppEnv>().get("/profile", validate("query", periodQuerySchema), (c) =>
    c.json(profile(state.db, c.req.valid("query"))),
  );
