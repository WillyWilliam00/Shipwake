import { repoParamsSchema } from "@shipwake/shared";
import { Hono } from "hono";
import { approveRepo, excludeRepo, listRepos } from "../../services/repos.ts";
import { ownerOnly, validate, type AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

/** Repositories and their approval state (the notice lists those awaiting approval). Owner only. */
export const repoRoutes = (state: AppState) =>
  new Hono<AppEnv>()
    .use(ownerOnly)
    .get("/", (c) => c.json({ repos: listRepos(state.db) }))
    .post("/:owner/:name/approve", validate("param", repoParamsSchema), (c) => {
      const { owner, name } = c.req.valid("param");
      const { config, ...result } = approveRepo(state.db, state.config(), `${owner}/${name}`);
      if (result.config_changed) state.saveConfig(config);
      return c.json(result);
    })
    .post("/:owner/:name/exclude", validate("param", repoParamsSchema), (c) => {
      const { owner, name } = c.req.valid("param");
      const { config, ...result } = excludeRepo(state.db, state.config(), `${owner}/${name}`);
      if (result.config_changed) state.saveConfig(config);
      return c.json(result);
    });
