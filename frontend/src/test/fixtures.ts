// Invented data for the component tests (the demo's fictional shop), typed with the API's shared schemas.
import type {
  Activity,
  DayWork,
  Heatmap,
  Profile,
  TechProfile,
  Learning,
  Me,
  Recent,
  RepoInfo,
  SearchResult,
  TaskDetail,
  TechDetail,
  TechOrigins,
  TechSummary,
} from "@shipwake/shared";
import type { z } from "zod";
import type { setupSchema } from "@shipwake/shared";

export const owner: Me = {
  role: "owner",
  who: { name: "local", node: "localhost" },
  network: "local",
  version: "0.4.0",
  version_label: "0.4.0 (release)",
  channel: "release",
  demo: false,
  setup_done: true,
  github_user: "alex-rivera",
  stats: { tasks: 3, learnings: 2, technologies: 4, new_technologies: 1, repos: 2, pending: 1 },
};

export const reader: Me = { ...owner, role: "reader", who: { login: "sam@example.com" } };

const sfra = { id: 1, name: "SFRA", kind: "framework" as const };

export const recent: Recent = {
  weeks: [
    {
      week: "2026-12-14",
      repos: [
        {
          repo: "northwind-shop/storefront",
          tasks: [
            {
              id: 1,
              repo: "northwind-shop/storefront",
              ticket: "NW-482",
              title: "Fix duplicated promotions in the cart after login",
              summary: "Merging the guest basket applied promotions twice.",
              first_at: "2026-12-14T10:00:00Z",
              last_at: "2026-12-15T10:00:00Z",
              learnings: 1,
              technologies: [sfra],
            },
          ],
        },
      ],
    },
  ],
  next_before: "2026-12-07",
};

export const learning: Learning = {
  id: 7,
  task_id: 1,
  title: "Basket merge must recalculate exactly once",
  body: "Move line items first, then call the calculate hook **once**.",
  keywords: ["basket merge"],
  learned_at: "2026-12-15T10:00:00Z",
  task_title: "Fix duplicated promotions in the cart after login",
  repo: "northwind-shop/storefront",
  ticket: "NW-482",
  technologies: [sfra],
};

export const task: TaskDetail = {
  id: 1,
  repo: "northwind-shop/storefront",
  key: "NW-482",
  ticket: "NW-482",
  title: "Fix duplicated promotions in the cart after login",
  summary: "Merging the guest basket applied promotions twice.",
  problem: "Customers saw the same discount twice.",
  solution: "Recalculate once at the end of the merge.",
  keywords: ["double discount"],
  first_at: "2026-12-14T10:00:00Z",
  last_at: "2026-12-15T10:00:00Z",
  created_at: "2026-12-15T10:00:00Z",
  updated_at: "2026-12-15T10:00:00Z",
  technologies: [sfra],
  sources: [
    {
      id: 11,
      kind: "pr",
      repo: "northwind-shop/storefront",
      ref: "512",
      branch: "develop",
      url: "https://github.com/northwind-shop/storefront/pull/512",
      title: "Fix duplicated promotions in the cart after login",
      merged_at: "2026-12-15T10:00:00Z",
      additions: 46,
      deletions: 12,
      tasks: [{ id: 2, repo: "northwind-shop/storefront", ticket: "NW-484", title: "Keep the promotion badge" }],
    },
  ],
  related: [{ id: 2, repo: "northwind-shop/storefront", ticket: "NW-484", title: "Keep the promotion badge" }],
  learnings: [learning],
};

const tech = (over: Partial<TechSummary> & Pick<TechSummary, "id" | "name">): TechSummary => ({
  kind: "tool",
  is_new: false,
  parent: null,
  tasks: 1,
  learnings: 0,
  aliases: [],
  ...over,
});

export const techList = {
  technologies: [
    tech({
      id: 1,
      name: "SFRA",
      kind: "framework",
      tasks: 5,
      learnings: 1,
      aliases: ["Storefront Reference Architecture"],
    }),
    tech({ id: 2, name: "Node.js", kind: "platform", tasks: 4, aliases: ["Node"] }),
    tech({ id: 3, name: "zsh", kind: "tool", tasks: 1, is_new: true }),
    tech({ id: 4, name: "Algolia", kind: "service", tasks: 2 }),
  ],
  kinds: ["language", "framework", "platform", "service", "tool", "library"],
};

export const techDetail: TechDetail = {
  id: 1,
  name: "SFRA",
  kind: "framework",
  is_new: false,
  parent_id: null,
  parent: "Salesforce Commerce Cloud",
  created_at: "2026-11-01T10:00:00Z",
  aliases: ["Storefront Reference Architecture"],
  children: [],
  counts: { tasks: 1, learnings: 1 },
  learnings: [learning],
  tasks: [{ ...recent.weeks[0].repos[0].tasks[0], summary: "Merging the guest basket applied promotions twice." }],
  years: [2025, 2026],
  year: null,
};

export const origins: TechOrigins = {
  id: 3,
  name: "zsh",
  kind: "tool",
  is_new: true,
  tasks: [
    {
      id: 5,
      repo: "alex-rivera/dotfiles",
      ticket: null,
      title: "Speed up the shell prompt",
      date: "2026-12-01T10:00:00Z",
      sources: [
        {
          id: 21,
          kind: "commit",
          repo: "alex-rivera/dotfiles",
          ref: "1a2b3c4d5e6f",
          url: "https://github.com/alex-rivera/dotfiles/commit/1a2b3c4d5e6f",
          title: "Lazy-load the completion",
          merged_at: "2026-12-01T10:00:00Z",
          label: "alex-rivera/dotfiles@1a2b3c4",
        },
      ],
    },
  ],
  learnings: [],
};

export const searchResult: SearchResult = {
  type: "task",
  id: 3,
  title: "Retry failed payment webhooks",
  repo: "northwind-shop/payments-api",
  ticket: "NW-301",
  date: "2026-11-20T10:00:00Z",
  technologies: ["Node.js"],
  snippet: "Failed \u0002webhook\u0003 deliveries are retried with backoff.",
  score: 1,
  task_id: 3,
  sources: [
    {
      kind: "pr",
      repo: "northwind-shop/payments-api",
      ref: "230",
      url: "https://github.com/northwind-shop/payments-api/pull/230",
      tasks: [],
    },
  ],
};

export const pendingRepo: RepoInfo = {
  name: "northwind-shop/admin-tools",
  state: "pending-approval",
  first_seen_at: "2026-12-16T10:00:00Z",
  decided_at: null,
  prs: 3,
  commits: 1,
  recorded: 0,
};

const idle: Activity = {
  active: false,
  queue: { pending: 0, awaiting_approval: 0, done: 10, skipped: 1, last_recorded: null, eta_seconds: null },
  collect: null,
  counters: { tasks: 1, techs: 1, learnings: 1, repos: 1, queue: 1, collect: 1 },
};

export const activity = (over: Partial<Activity> = {}): Activity => ({ ...idle, ...over });

export const setup: z.infer<typeof setupSchema> = {
  requirements: [
    { id: "node", ok: true, detail: "Node.js 24.11.0", fix: null, needs: null, required: true },
    { id: "gh", ok: true, detail: "/usr/bin/gh", fix: null, needs: null, required: true },
    {
      id: "tailscale",
      ok: false,
      detail: "not running: Shipwake works on this machine only",
      fix: "sudo tailscale up",
      needs: "human",
      required: false,
    },
    {
      id: "agent",
      ok: false,
      detail: "neither Claude Code nor Codex found",
      fix: "install Claude Code or Codex",
      needs: "human",
      required: true,
    },
  ],
  accounts: [
    { login: "alex-rivera", active: true, state: "success" },
    { login: "alex-at-northwind", active: false, state: "success" },
  ],
  skills: {
    ok: false,
    shared_dir: "~/.agents/skills",
    agents: [{ id: "claude", name: "Claude Code", how: "link in ~/.claude/skills" }],
    targets: [
      {
        kind: "shared",
        id: "shared",
        name: "shared",
        dir: "~/.agents/skills",
        mode: "copy",
        skills: { "shipwake-record": "current", "shipwake-recall": "outdated" },
      },
    ],
    conflicts: [],
  },
  link: { path: "~/.local/bin/shipwake", linked: true, on_path: true, target: "~/shipwake/shipwake" },
  urls: ["http://localhost:8790/"],
  network: "local",
  config: {
    github_user: "alex-rivera",
    owner_login: "",
    others: "read",
    port: 8790,
    branches: ["main", "develop"],
    exclude_owners: ["some-oss"],
    exclude_repos: [],
    include_repos: [],
    setup_done: false,
    update_check: true,
    skills_agents: [],
    skills_dirs: [],
    skills_copy: false,
    network: "auto",
  },
  queue: { pending: 2, awaiting_approval: 4, done: 10, skipped: 1 },
  job: { running: false, since: null, repos_done: 0, current: null, errors: [], result: null },
};

// "Your profile" (the period 2026-10-01 to 2026-12-29)
const period = { from: "2026-10-01", to: "2026-12-29", previous: { from: "2026-07-03", to: "2026-09-30" } };

export const profile: Profile = {
  period,
  totals: { tasks: 12, prs: 10, commits: 4, repos: 2, learnings: 3, active_days: 9 },
  previous_totals: { tasks: 8, prs: 9, commits: 4, repos: 2, learnings: 5, active_days: 7 },
  technologies: [
    {
      ...sfra,
      tasks: 7,
      learnings: 2,
      previous_tasks: 3,
      trend: "growing",
      first_used: "2025-03-02",
      last_used: "2026-12-20",
    },
    {
      id: 3,
      name: "TypeScript",
      kind: "language",
      tasks: 4,
      learnings: 0,
      previous_tasks: 4,
      trend: "steady",
      first_used: "2025-06-11",
      last_used: "2026-12-18",
    },
    {
      id: 4,
      name: "Vitest",
      kind: "tool",
      tasks: 2,
      learnings: 1,
      previous_tasks: 0,
      trend: "new",
      first_used: "2026-10-04",
      last_used: "2026-12-01",
    },
    {
      id: 5,
      name: "Webpack",
      kind: "tool",
      tasks: 0,
      learnings: 0,
      previous_tasks: 2,
      trend: "fading",
      first_used: "2024-11-20",
      last_used: "2026-08-14",
    },
  ],
  repos: [
    { repo: "northwind-shop/storefront", tasks: 9 },
    { repo: "northwind-shop/payments-api", tasks: 3 },
  ],
};

export const heatmap: Heatmap = {
  from: period.from,
  to: period.to,
  by: "tasks",
  days: [
    { date: "2026-10-05", count: 1 },
    { date: "2026-12-15", count: 3 },
  ],
  total: 4,
  max: 3,
};

export const dayWork: DayWork = {
  date: "2026-12-15",
  tasks: [
    {
      id: 1,
      repo: "northwind-shop/storefront",
      ticket: "NW-482",
      title: "Fix duplicated promotions in the cart after login",
      sources: [
        {
          id: 1,
          kind: "pr",
          ref: "512",
          label: "northwind-shop/storefront#512",
          url: "https://github.com/northwind-shop/storefront/pull/512",
          title: "fix(cart): recalculate once after the basket merge",
          merged_at: "2026-12-15T10:00:00Z",
        },
      ],
    },
  ],
};

export const techUsage: TechProfile = {
  ...sfra,
  period: { from: null, to: "2026-12-29", previous: null },
  first_used: "2026-10-04",
  last_used: "2026-12-20",
  tasks: 7,
  learnings: 2,
  months: [
    { month: "2026-10", tasks: 2 },
    { month: "2026-11", tasks: 0 },
    { month: "2026-12", tasks: 5 },
  ],
  related: [
    { id: 3, name: "TypeScript", kind: "language", tasks: 4 },
    { id: 6, name: "Salesforce Commerce Cloud", kind: "platform", tasks: 2 },
  ],
};
