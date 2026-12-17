import { rmSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { dirname } from "node:path";
import { Command } from "@commander-js/extra-typings";
import { configPath, dataDir, loadConfig, skillsOptions } from "../../system/config.ts";
import { appDir, removeInstall } from "../../system/install.ts";
import { BUNDLED, ROOT } from "../../system/paths.ts";
import { DEVELOPMENT_NOTE } from "../../system/release.ts";
import { uninstallSkills } from "../../system/skills.ts";
import { OK, run, USAGE } from "../run.ts";

async function confirmPurge(what: string[]): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(
      `This deletes your Shipwake data for good:\n${what.map((w) => `  ${w}`).join("\n")}\nType "purge" to confirm: `,
    );
    return answer.trim() === "purge";
  } finally {
    rl.close();
  }
}

export const uninstallCommand = () =>
  new Command("uninstall")
    .description(
      "remove Shipwake (the installed versions, the shipwake command and Shipwake's skills); the database and config " +
        "stay unless --purge",
    )
    .option("--purge", "also delete the database and the config (asks to confirm)")
    .option("--yes", "confirm --purge without asking")
    .action((opts, cmd) =>
      run(cmd, async ({ out }) => {
        if (!BUNDLED) return out.error(DEVELOPMENT_NOTE);
        const app = appDir();
        if (!app) {
          return out.error(
            `this copy of Shipwake (${ROOT}) was not installed with install.sh: delete that folder yourself ` +
              "(shipwake skills uninstall removes the skills first).",
          );
        }
        const data = [dataDir(), dirname(configPath())];
        if (opts.purge && !opts.yes && !(await confirmPurge(data))) {
          return out.error(
            process.stdin.isTTY
              ? "not confirmed: nothing removed"
              : `--purge deletes ${data.join(" and ")}; add --yes to confirm`,
            USAGE,
          );
        }
        const skills = uninstallSkills(skillsOptions(loadConfig()));
        const removed = [...skills.removed, ...removeInstall(app)];
        if (opts.purge) {
          for (const dir of data) rmSync(dir, { recursive: true, force: true });
          removed.push(...data);
        }
        const lines = [
          ...removed.map((p) => `removed ${p}`),
          ...skills.kept.map((k) => `kept ${k.path}: ${k.reason}`),
          opts.purge
            ? "Shipwake is uninstalled, data included."
            : `Shipwake is uninstalled. Your data is still in ${data.join(" and ")} (shipwake uninstall --purge, or ` +
              "delete them, to remove it).",
        ];
        out.emit({ removed, kept: skills.kept, purged: !!opts.purge }, lines.join("\n"));
        return OK;
      }),
    );
