// The owner's side: who is calling, configuration, setup checks, repositories, collecting, skills, updates.
import { z } from "zod";
import { statsSchema } from "./records.ts";

const strings = z.array(z.string());

export const NETWORK_SETTINGS = ["auto", "local", "tailscale"] as const;
export const networkSettingSchema = z.enum(NETWORK_SETTINGS);
export type NetworkSetting = z.infer<typeof networkSettingSchema>;

/** ~/.config/devlog/config.toml */
export const configSchema = z.object({
  /** Whose work to read; also the gh account used for API calls. */
  github_user: z.string(),
  /** Tailscale login of the owner (full access from their devices). */
  owner_login: z.string(),
  /** What other tailnet users get. */
  others: z.enum(["read", "none"]),
  port: z.number().int().min(1).max(65535),
  branches: strings,
  exclude_owners: strings,
  /** Glob patterns on owner/name. */
  exclude_repos: strings,
  /** owner/name, added to the discovered ones (and approved). */
  include_repos: strings,
  setup_done: z.boolean(),
  update_check: z.boolean(),
  /** release: follow vX.Y.Z tags; dev: stay on the branch. */
  channel: z.enum(["release", "dev"]),
  /** Agents to install skills for even when not detected (devlog skills install --agent). */
  skills_agents: strings,
  /** Extra skills folders (devlog skills install --skills-dir). */
  skills_dirs: strings,
  /** Copies instead of symlinks (devlog skills install --copy). */
  skills_copy: z.boolean(),
  /** auto: Tailscale when it runs, else local only; local: 127.0.0.1 only; tailscale: required. */
  network: networkSettingSchema,
});
export type Config = z.infer<typeof configSchema>;

const nonEmptyList = z.array(z.string().trim().min(1, "must not be empty"));

/** PATCH /api/config: the fields the web UI may change. */
export const configPatchSchema = z.strictObject({
  github_user: z.string().trim().optional(),
  owner_login: z.string().trim().optional(),
  others: z.enum(["read", "none"]).optional(),
  branches: nonEmptyList.optional(),
  exclude_owners: nonEmptyList.optional(),
  exclude_repos: nonEmptyList.optional(),
  include_repos: nonEmptyList.optional(),
  setup_done: z.boolean().optional(),
  update_check: z.boolean().optional(),
  skills_dirs: z
    .array(
      z
        .string()
        .trim()
        .regex(/^(~\/|\/)/, "must be an absolute path (/… or ~/…)"),
    )
    .optional(),
});
export type ConfigPatch = z.infer<typeof configPatchSchema>;

export const roleSchema = z.enum(["owner", "reader", "none"]);
export type Role = z.infer<typeof roleSchema>;

export const whoSchema = z.object({
  login: z.string().optional(),
  name: z.string().optional(),
  node: z.string().optional(),
  tags: strings.optional(),
});
export type Who = z.infer<typeof whoSchema>;

/** GET /api/me: the caller's role and what is running. */
export const meSchema = z.object({
  role: roleSchema,
  who: whoSchema,
  network: z.enum(["local", "tailscale"]),
  version: z.string(),
  version_label: z.string(),
  channel: z.enum(["release", "dev"]),
  demo: z.boolean(),
  setup_done: z.boolean(),
  github_user: z.string(),
  stats: statsSchema,
});
export type Me = z.infer<typeof meSchema>;

/** One check of `devlog doctor` and the setup page. */
export const checkSchema = z.object({
  id: z.string(),
  ok: z.boolean(),
  detail: z.string(),
  fix: z.string().nullable(),
  needs: z.enum(["human", "agent"]).nullable(),
  required: z.boolean(),
});
export type Check = z.infer<typeof checkSchema>;

export const repoStateSchema = z.enum(["approved", "excluded", "pending-approval"]);
export type RepoState = z.infer<typeof repoStateSchema>;

export const repoInfoSchema = z.object({
  name: z.string(),
  state: repoStateSchema,
  first_seen_at: z.string(),
  decided_at: z.string().nullable(),
  /** Queued (pending) PRs and commits. */
  prs: z.number(),
  commits: z.number(),
  /** Recorded sources. */
  recorded: z.number(),
});
export type RepoInfo = z.infer<typeof repoInfoSchema>;

export const repoListSchema = z.object({ repos: z.array(repoInfoSchema) });
export const repoParamsSchema = z.object({ owner: z.string(), name: z.string() });

export const repoDecisionSchema = z.object({
  repo: z.string(),
  state: repoStateSchema,
  /** approve: queued sources that now go to the agent. */
  queued: z.number().optional(),
  /** exclude: queued sources marked skipped. */
  skipped: z.number().optional(),
  config_changed: z.boolean(),
});

/** A repository found on GitHub (search), with hit counts. */
export const discoveredRepoSchema = z.object({
  name: z.string(),
  prs: z.number(),
  commits: z.number(),
  excluded: z.boolean(),
  manual: z.boolean(),
});
export type DiscoveredRepo = z.infer<typeof discoveredRepoSchema>;

/** POST /api/setup/discover: the repositories the chosen account worked on, with config choices not saved yet. */
export const discoverInputSchema = configPatchSchema
  .pick({ github_user: true, exclude_owners: true, exclude_repos: true, include_repos: true })
  .extend({ months: z.number().int().min(1).max(60).default(12) });

export const queueCountsSchema = z.object({
  /** What the agent can record now. */
  pending: z.number(),
  /** Queued in repositories the owner has not approved yet. */
  awaiting_approval: z.number(),
  done: z.number(),
  skipped: z.number(),
});
export type QueueCounts = z.infer<typeof queueCountsSchema>;

const collectErrorSchema = z.object({ repo: z.string().nullable(), error: z.string() });

export const collectResultSchema = z.object({
  repos: z.number(),
  prs: z.number(),
  commits: z.number(),
  skipped: z.number(),
  pending: z.number(),
  awaiting_approval: z.array(z.object({ name: z.string(), prs: z.number(), commits: z.number() })),
  errors: z.array(collectErrorSchema),
});
export type CollectResult = z.infer<typeof collectResultSchema>;

/** A collection started from the web UI (it runs `devlog collect` in a child process). */
export const collectJobSchema = z.object({
  running: z.boolean(),
  since: z.string().nullable(),
  repos_done: z.number(),
  current: z.string().nullable(),
  errors: z.array(collectErrorSchema),
  result: collectResultSchema.nullable(),
});
export type CollectJob = z.infer<typeof collectJobSchema>;

export const collectStartSchema = z.strictObject({
  /** Months to look back; omitted: the last day. */
  months: z.number().int().min(1).max(60).optional(),
});

export const collectStatusSchema = z.object({ job: collectJobSchema, queue: queueCountsSchema });

const agentSummarySchema = z.object({ id: z.string(), name: z.string(), how: z.string() });
const skillStateSchema = z.enum(["current", "outdated", "missing", "foreign"]);

export const skillsStatusSchema = z.object({
  ok: z.boolean(),
  shared_dir: z.string(),
  agents: z.array(agentSummarySchema),
  targets: z.array(
    z.object({
      kind: z.enum(["shared", "agent", "custom"]),
      id: z.string(),
      name: z.string(),
      dir: z.string(),
      mode: z.enum(["copy", "link"]),
      skills: z.record(z.string(), skillStateSchema),
    }),
  ),
  conflicts: z.array(z.object({ skill: z.string(), path: z.string() })),
});
export type SkillsStatus = z.infer<typeof skillsStatusSchema>;

export const installResultSchema = z.object({
  installed: z.array(
    z.object({
      skill: z.string(),
      path: z.string(),
      how: z.enum(["copy", "link"]),
      replaced: z.literal("legacy").optional(),
    }),
  ),
  conflicts: z.array(z.object({ skill: z.string(), path: z.string(), reason: z.string() })),
  agents: z.array(agentSummarySchema),
});
export type InstallResult = z.infer<typeof installResultSchema>;

export const linkStatusSchema = z.object({
  path: z.string(),
  linked: z.boolean(),
  on_path: z.boolean(),
  target: z.string().nullable(),
});

/** GET /api/setup: everything the setup page shows. */
export const setupSchema = z.object({
  requirements: z.array(checkSchema),
  accounts: z.array(z.object({ login: z.string(), active: z.boolean(), state: z.string() })),
  skills: skillsStatusSchema,
  link: linkStatusSchema,
  urls: strings,
  network: z.enum(["local", "tailscale"]),
  config: configSchema,
  queue: queueCountsSchema,
  job: collectJobSchema,
});

export const updateInfoSchema = z.object({
  current: z.string(),
  latest: z.string().nullable(),
  tag: z.string().optional(),
  available: z.boolean(),
  changes: z.array(z.object({ version: z.string(), notes: z.string() })),
  at_tag: z.boolean().optional(),
  /** newer-release; not-at-tag: same version, other commit; ahead: an unreleased newer version. */
  reason: z.enum(["newer-release", "not-at-tag", "ahead"]).optional(),
  error: z.string().optional(),
});
export type UpdateInfo = z.infer<typeof updateInfoSchema>;
