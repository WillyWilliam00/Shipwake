import { collectStartSchema, configPatchSchema, discoverInputSchema, type Config } from "@shipwake/shared";
import { Hono } from "hono";
import { queueCounts } from "../../services/collect.ts";
import { requirements } from "../../services/doctor.ts";
import { invalid } from "../../services/errors.ts";
import { ghAccounts } from "../../github/gh.ts";
import { repoExcluded, skillsOptions } from "../../system/config.ts";
import { linkStatus } from "../../system/link.ts";
import { BUNDLED, VERSION } from "../../system/paths.ts";
import { cachedUpdateCheck } from "../../system/release.ts";
import { installSkills, skillsStatus } from "../../system/skills.ts";
import { DEMO_REPOS, DEMO_SETUP } from "../demo.ts";
import { ownerOnly, validate, type AppEnv } from "../http.ts";
import type { AppState } from "../state.ts";

const withPatch = (cfg: Config, patch: Partial<Config>): Config => ({ ...cfg, ...patch });

/** The owner's screens: setup, settings, collecting, skills, updates. */
export const setupRoutes = (state: AppState) =>
  new Hono<AppEnv>()
    .get("/setup", ownerOnly, (c) => {
      const cfg = state.config();
      const machine = state.demo
        ? DEMO_SETUP
        : {
            requirements: requirements(cfg.network),
            accounts: ghAccounts(),
            skills: skillsStatus(skillsOptions(cfg)),
            link: linkStatus(),
            urls: state.urls,
            network: state.network,
          };
      return c.json({ ...machine, config: cfg, queue: queueCounts(state.db), job: state.job });
    })
    // the repositories the chosen account worked on, with exclusions not saved yet
    .post("/setup/discover", ownerOnly, validate("json", discoverInputSchema), async (c) => {
      const { months, ...patch } = c.req.valid("json");
      const cfg = withPatch(state.config(), patch);
      if (!cfg.github_user) throw invalid("choose a GitHub account first");
      const raw = state.demo ? DEMO_REPOS : await state.discover(cfg.github_user, months);
      const manual = new Set(cfg.include_repos);
      const found = raw.map((r) => ({
        ...r,
        manual: r.manual || manual.has(r.name),
        excluded: !manual.has(r.name) && repoExcluded(r.name, cfg),
      }));
      for (const name of manual) {
        if (!found.some((r) => r.name === name))
          found.push({ name, prs: 0, commits: 0, excluded: false, manual: true });
      }
      return c.json({ repos: found });
    })
    .get("/config", ownerOnly, (c) => c.json(state.config()))
    .patch("/config", ownerOnly, validate("json", configPatchSchema), (c) => {
      const cfg = withPatch(state.config(), c.req.valid("json"));
      state.saveConfig(cfg);
      state.syncRepos();
      return c.json(cfg);
    })
    .get("/collect", ownerOnly, (c) => c.json({ job: state.job, queue: queueCounts(state.db) }))
    // start `shipwake collect` for the last `months` (without: since the last collect, the last 30 days on the first)
    .post("/collect", ownerOnly, validate("json", collectStartSchema), (c) => {
      const { months } = c.req.valid("json");
      if (state.demo) {
        const since = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
        const result = {
          since,
          first_collect: null,
          repos: 5,
          prs: 0,
          commits: 0,
          skipped: 0,
          pending: 2,
          awaiting_approval: [],
          errors: [],
        };
        return c.json({ ...state.job, result });
      }
      return c.json(state.startCollect(months ? `${months}m` : null), 202);
    })
    .get("/skills", ownerOnly, (c) =>
      c.json(state.demo ? DEMO_SETUP.skills : skillsStatus(skillsOptions(state.config()))),
    )
    .post("/skills/install", ownerOnly, (c) =>
      c.json(
        state.demo
          ? { installed: [], conflicts: [], agents: DEMO_SETUP.skills.agents }
          : installSkills(skillsOptions(state.config())),
      ),
    )
    // a development build updates with git pull, so it gets no release notice
    .get("/update", ownerOnly, async (c) => {
      const cfg = state.config();
      const off = state.demo || !cfg.update_check || !BUNDLED;
      return c.json(
        off ? { current: VERSION, latest: null, available: false, changes: [] } : await cachedUpdateCheck(),
      );
    });
