import { Command } from "@commander-js/extra-typings";
import type { InstallResult } from "@shipwake/shared";
import { loadConfig, saveConfig, skillsOptions } from "../../system/config.ts";
import { agentById, AGENTS, expandDir, installSkills, skillsStatus, uninstallSkills } from "../../system/skills.ts";
import { ATTENTION, collectValues, OK, run, UsageError } from "../run.ts";

function installText(r: InstallResult): string {
  const agents = r.agents.map((a) => `${a.name} (${a.how})`).join("; ");
  return [
    `agents: ${agents || "none detected (the copy in ~/.agents/skills is there for when you install one)"}`,
    ...r.installed.map(
      (i) =>
        `${i.how === "link" ? "linked" : "copied"} ${i.path}${i.replaced ? " (replaced an older Shipwake copy)" : ""}`,
    ),
    ...r.conflicts.map((c) => `skipped ${c.path}: ${c.reason}`),
  ].join("\n");
}

const install = () =>
  new Command("install")
    .description("a copy in ~/.agents/skills (read by most agents) and a link for Claude Code; options are saved")
    .option("--agent <id>", `also install for this agent: ${AGENTS.map((a) => a.id).join(", ")}`, collectValues)
    .option("--skills-dir <path>", "also install into this folder", collectValues)
    .option("--copy", "copy instead of linking")
    .action((opts, cmd) =>
      run(cmd, ({ out }) => {
        let cfg = loadConfig();
        const unknown = (opts.agent ?? []).filter((id) => !agentById(id));
        if (unknown.length)
          throw new UsageError(`unknown agent ${unknown.join(", ")}; known: ${AGENTS.map((a) => a.id).join(", ")}`);
        // saved, so later installs (and updates) go to the same places
        const agents = [...new Set([...cfg.skills_agents, ...(opts.agent ?? [])])];
        const dirs = [...new Set([...cfg.skills_dirs, ...(opts.skillsDir ?? []).map((d) => expandDir(d))])];
        const copy = cfg.skills_copy || !!opts.copy;
        if (
          agents.length !== cfg.skills_agents.length ||
          dirs.length !== cfg.skills_dirs.length ||
          copy !== cfg.skills_copy
        ) {
          cfg = { ...cfg, skills_agents: agents, skills_dirs: dirs, skills_copy: copy };
          saveConfig(cfg);
        }
        const r = installSkills(skillsOptions(cfg));
        out.emit(r, installText(r));
        return r.conflicts.length ? ATTENTION : OK;
      }),
    );

const status = () =>
  new Command("status")
    .description("where the skills are installed and whether they are current")
    .action((_opts, cmd) =>
      run(cmd, ({ out }) => {
        const s = skillsStatus(skillsOptions(loadConfig()));
        const lines = [
          `agents: ${s.agents.map((a) => `${a.name} (${a.how})`).join("; ") || "none detected"}`,
          ...s.targets.map(
            (t) =>
              `${t.dir}  [${t.kind === "agent" ? t.name : t.kind}, ${t.mode}]\n` +
              Object.entries(t.skills)
                .map(([n, st]) => `    ${n}: ${st === "foreign" ? "someone else's folder (left alone)" : st}`)
                .join("\n"),
          ),
        ];
        if (s.conflicts.length)
          lines.push("", "Folders not made by Shipwake are never overwritten: move them away first.");
        if (!s.ok) lines.push("", "Install or refresh: shipwake skills install");
        out.emit(s, lines.join("\n"));
        return s.ok ? OK : ATTENTION;
      }),
    );

const uninstall = () =>
  new Command("uninstall").description("remove Shipwake's copies and links").action((_opts, cmd) =>
    run(cmd, ({ out }) => {
      const r = uninstallSkills(skillsOptions(loadConfig()));
      const lines = [...r.removed.map((p) => `removed ${p}`), ...r.kept.map((k) => `kept ${k.path}: ${k.reason}`)];
      out.emit(r, lines.join("\n") || "nothing to remove");
      return OK;
    }),
  );

export const skillsCommand = () =>
  new Command("skills")
    .description("install the Shipwake skills for your coding agents")
    .addCommand(install())
    .addCommand(status())
    .addCommand(uninstall());
