// What the setup screens show in demo mode: invented, nothing is read from this machine.
import type { DiscoveredRepo } from "@shipwake/shared";

export const DEMO_SETUP = {
  requirements: [
    { id: "node", ok: true, detail: "Node.js 24.11.0", fix: null, needs: null, required: true },
    { id: "gh", ok: true, detail: "/usr/bin/gh", fix: null, needs: null, required: true },
    { id: "gh_login", ok: true, detail: "alex-rivera, alex-at-northwind", fix: null, needs: null, required: true },
    {
      id: "tailscale",
      ok: true,
      detail: "Tailscale IP 100.101.102.103: reachable from your other devices",
      fix: null,
      needs: null,
      required: false,
    },
    {
      id: "agent",
      ok: false,
      detail: "neither Claude Code nor Codex found",
      fix: "install Claude Code (https://claude.com/claude-code) or Codex (https://developers.openai.com/codex)",
      needs: "human" as const,
      required: true,
    },
  ],
  accounts: [
    { login: "alex-rivera", active: false, state: "success" },
    { login: "alex-at-northwind", active: true, state: "success" },
  ],
  skills: {
    ok: false,
    shared_dir: "~/.agents/skills",
    conflicts: [],
    agents: [
      { id: "claude", name: "Claude Code", how: "link in ~/.claude/skills" },
      { id: "codex", name: "Codex", how: "reads ~/.agents/skills" },
    ],
    targets: [
      {
        kind: "shared" as const,
        id: "shared",
        name: "shared (~/.agents/skills)",
        dir: "~/.agents/skills",
        mode: "copy" as const,
        skills: { "shipwake-record": "current" as const, "shipwake-recall": "current" as const },
      },
      {
        kind: "agent" as const,
        id: "claude",
        name: "Claude Code",
        dir: "~/.claude/skills",
        mode: "link" as const,
        skills: { "shipwake-record": "current" as const, "shipwake-recall": "missing" as const },
      },
    ],
  },
  link: {
    path: "~/.local/bin/shipwake",
    linked: true,
    on_path: true,
    target: "~/.local/share/shipwake/app/current/bin/shipwake",
  },
  urls: ["http://devbox.tailnet-example.ts.net:8790/", "http://100.101.102.103:8790/"],
  network: "tailscale" as const,
};

export const DEMO_REPOS: DiscoveredRepo[] = [
  { name: "northwind-shop/storefront", prs: 48, commits: 6, excluded: false, manual: false },
  { name: "northwind-shop/payments-api", prs: 21, commits: 2, excluded: false, manual: false },
  { name: "northwind-shop/search-service", prs: 9, commits: 0, excluded: false, manual: false },
  { name: "northwind-shop/infra", prs: 7, commits: 11, excluded: false, manual: false },
  { name: "alex-rivera/dotfiles", prs: 0, commits: 23, excluded: false, manual: false },
  { name: "some-oss/awesome-list", prs: 1, commits: 0, excluded: true, manual: false },
];
