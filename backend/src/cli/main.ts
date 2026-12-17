// `shipwake` command line. Every command accepts --json. Exit codes: 0 ok, 1 error, 2 usage, 3 needs attention.
import { Command, CommanderError } from "@commander-js/extra-typings";
import { VERSION } from "../system/paths.ts";
import { versionInfo } from "../system/release.ts";
import { addCommand } from "./commands/add.ts";
import { collectCommand } from "./commands/collect.ts";
import { demoCommand } from "./commands/demo.ts";
import { doctorCommand } from "./commands/doctor.ts";
import { initCommand } from "./commands/init.ts";
import { learningCommand } from "./commands/learning.ts";
import { migrateCommand } from "./commands/migrate.ts";
import { queueCommand } from "./commands/queue.ts";
import { reportCommand } from "./commands/report.ts";
import { reposCommand } from "./commands/repos.ts";
import { schemaCommand } from "./commands/schema.ts";
import { searchCommand } from "./commands/search.ts";
import { serveCommand } from "./commands/serve.ts";
import { showCommand } from "./commands/show.ts";
import { skillsCommand } from "./commands/skills.ts";
import { startCommand } from "./commands/start.ts";
import { taskCommand } from "./commands/task.ts";
import { techCommand } from "./commands/tech.ts";
import { uninstallCommand } from "./commands/uninstall.ts";
import { updateCommand } from "./commands/update.ts";
import { lastExitCode, OK, USAGE } from "./run.ts";

function program() {
  const root = new Command("shipwake")
    .description(`Shipwake ${VERSION}: a searchable log of your engineering work, built from GitHub.`)
    .version(`shipwake ${versionInfo().label}`, "-v, --version")
    .option("--json", "machine-readable output")
    .option("--demo", "use the demo database (shipwake demo builds it)")
    .option("--db <file>", "use this database file")
    .showHelpAfterError("Run `shipwake --help` for usage.")
    .exitOverride();
  const commands = [
    startCommand(),
    initCommand(),
    serveCommand(),
    doctorCommand(),
    skillsCommand(),
    collectCommand(),
    reposCommand(),
    queueCommand(),
    addCommand(),
    schemaCommand(),
    searchCommand(),
    showCommand(),
    taskCommand(),
    learningCommand(),
    techCommand(),
    reportCommand(),
    demoCommand(),
    migrateCommand(),
    updateCommand(),
    uninstallCommand(),
  ];
  for (const cmd of commands) {
    root.addCommand(cmd);
    for (const sub of [cmd, ...cmd.commands]) sub.exitOverride();
  }
  return root;
}

/** Run the CLI and return its exit code. */
export async function main(argv = process.argv.slice(2)): Promise<number> {
  const root = program();
  if (!argv.length) {
    root.outputHelp();
    return USAGE;
  }
  try {
    await root.parseAsync(argv, { from: "user" });
  } catch (e) {
    if (e instanceof CommanderError) {
      // help and version are not errors
      return e.code === "commander.helpDisplayed" || e.code === "commander.version" || e.code === "commander.help"
        ? OK
        : USAGE;
    }
    throw e;
  }
  return lastExitCode();
}

/** Run the CLI as the process: exit only once stdout and stderr are flushed (process.exit() drops what a pipe has
 * not taken yet, 64 KiB). */
export async function runMain(): Promise<void> {
  const code = await main();
  process.exitCode = code;
  process.stdout.write("", () => process.stderr.write("", () => process.exit(code)));
}

if (process.argv[1] === import.meta.filename) await runMain();
