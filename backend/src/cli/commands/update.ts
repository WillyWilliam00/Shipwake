import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "@commander-js/extra-typings";
import type { UpdateInfo } from "@shipwake/shared";
import { loadConfig, skillsOptions } from "../../system/config.ts";
import { appDir, extractRelease, rollback, switchTo } from "../../system/install.ts";
import { BUNDLED, ROOT } from "../../system/paths.ts";
import {
  checkUpdate,
  compareVersions,
  defaultDeps,
  DEVELOPMENT_NOTE,
  downloadRelease,
  findRelease,
} from "../../system/release.ts";
import { skillsPresent } from "../../system/skills.ts";
import { ATTENTION, ERROR, OK, run } from "../run.ts";

const RESTART = "If `shipwake start` is running, stop it with Ctrl+C and start it again to use the new version.";
const NOT_INSTALLED =
  `this copy of Shipwake (${ROOT}) was not installed with install.sh, so shipwake update cannot replace it. Installed ` +
  "with mise: mise upgrade. Otherwise install with: " +
  "curl -fsSL https://github.com/WillyWilliam00/Shipwake/releases/latest/download/install.sh | sh";

const notes = (info: UpdateInfo) =>
  [
    `Shipwake ${info.latest} is available (you have ${info.current})`,
    "",
    ...info.changes.flatMap((c) => [`## ${c.version}`, c.notes, ""]),
  ]
    .join("\n")
    .trimEnd();

export const updateCommand = () =>
  new Command("update")
    .description(
      "install the latest release beside this one (verified like install.sh) and switch to it; the previous " +
        "version is kept for --rollback",
    )
    .option("--check", "only say whether a newer release exists (exit 3 when one does)")
    .option("--rollback", "return to the version installed before the last update")
    .action((opts, cmd) =>
      run(cmd, async ({ out }) => {
        if (!BUNDLED) {
          out.emit({ development: true, updated: false, message: DEVELOPMENT_NOTE }, DEVELOPMENT_NOTE);
          return OK;
        }
        const app = appDir();
        if (opts.rollback) {
          if (!app) return out.error(NOT_INSTALLED);
          const r = rollback(app);
          const older = compareVersions(r.to, r.from) < 0;
          const text = [
            `Shipwake ${r.to} is current again (${r.from} is kept as the previous version).`,
            ...(older
              ? [
                  `The database keeps the migrations ${r.from} applied; the copy made before them is next to it ` +
                    "(shipwake.db.bak-*) if you need it.",
                ]
              : []),
            RESTART,
          ].join("\n");
          out.emit({ ...r, restart: RESTART }, text);
          return OK;
        }
        const deps = defaultDeps();
        const info = await checkUpdate(undefined, deps);
        if (info.error) return out.error(`cannot check for updates: ${info.error}`);
        if (!info.available || !info.latest) {
          const text =
            info.reason === "ahead"
              ? `Shipwake ${info.current} is newer than the latest release (${info.latest})`
              : `Shipwake ${info.current} is up to date${info.latest ? ` (latest release ${info.latest})` : ""}`;
          out.emit(info, text);
          return OK;
        }
        if (opts.check) {
          out.emit(info, `${notes(info)}\n\nUpgrade with: shipwake update`);
          return ATTENTION;
        }
        if (!app) return out.error(NOT_INSTALLED);
        if (!out.json) console.log(`${notes(info)}\n`);
        const tmp = mkdtempSync(join(tmpdir(), "shipwake-update-"));
        let downloaded;
        try {
          downloaded = await downloadRelease(await findRelease(deps, info.latest), tmp, deps);
          extractRelease(downloaded.archive, downloaded.version, app);
        } finally {
          rmSync(tmp, { recursive: true, force: true });
        }
        const switched = switchTo(app, downloaded.version);
        // the skills of the new version, where Shipwake installed them before (its own code does it)
        let skills: string | null = null;
        if (skillsPresent(skillsOptions(loadConfig()))) {
          const s = spawnSync(join(app, downloaded.version, "bin", "shipwake"), ["skills", "install"], {
            encoding: "utf8",
          });
          skills = s.status === 0 || s.status === ATTENTION ? "refreshed" : `failed: ${(s.stderr || s.stdout).trim()}`;
        }
        const attestation =
          downloaded.attestation === "verified"
            ? "attestation verified"
            : "attestation check skipped (needs gh, logged in)";
        const lines = [
          `updated to ${downloaded.version} (checksum ok, ${attestation}); ${switched.previous ?? info.current} is ` +
            "kept for shipwake update --rollback.",
          ...(skills ? [`skills ${skills}`] : []),
          "The database is backed up and migrated the next time Shipwake starts.",
          RESTART,
        ];
        out.emit(
          {
            updated_to: downloaded.version,
            ...switched,
            sha256: downloaded.sha256,
            attestation: downloaded.attestation,
            skills,
            restart: RESTART,
          },
          lines.join("\n"),
        );
        return skills?.startsWith("failed") ? ERROR : OK;
      }),
    );
