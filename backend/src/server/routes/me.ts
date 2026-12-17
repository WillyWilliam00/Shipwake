import type { Me } from "@shipwake/shared";
import { Hono } from "hono";
import { stats } from "../../services/tasks.ts";
import { VERSION } from "../../system/paths.ts";
import type { AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

/** Who is calling and what is running; the counts shown in the header. Readers too. */
export const meRoutes = (state: AppState) =>
  new Hono<AppEnv>()
    .get("/me", (c) => {
      const cfg = state.config();
      const me: Me = {
        role: c.get("role"),
        who: c.get("who"),
        network: state.network,
        version: VERSION,
        version_label: state.version.label,
        channel: state.version.channel,
        demo: state.demo,
        setup_done: cfg.setup_done,
        github_user: cfg.github_user,
        stats: stats(state.db),
      };
      return c.json(me);
    })
    .get("/stats", (c) => c.json(stats(state.db)));
