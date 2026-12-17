// `npm run bundle`: the release archive, as CI builds it for a GitHub Release.
//
//   dist/release/shipwake-<version>.tar.gz   one top folder shipwake-<version>/ (layout in backend/src/system/paths.ts)
//   dist/release/install.sh                 the installer (a copy of the one at the root)
//   dist/release/SHA256SUMS                 checksums of the two, in `sha256sum --check` format
//
// Options: --version <v> (default: package.json's; tests build older fake versions), --out <dir>,
// --skip-frontend-build (reuse frontend/dist, which must exist).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");

const { values } = parseArgs({
  options: {
    version: { type: "string" },
    out: { type: "string" },
    "skip-frontend-build": { type: "boolean" },
  },
});

const version =
  values.version ?? (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`not a release version: ${version}`);
const out = resolve(values.out ?? join(ROOT, "dist", "release"));
const name = `shipwake-${version}`;
const stage = join(out, name);

const sh = (cmd: string, args: string[], cwd = ROOT, env: Record<string, string> = {}) =>
  execFileSync(cmd, args, { cwd, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, ...env } });
const copy = (from: string, to: string) => cpSync(join(ROOT, from), join(stage, to), { recursive: true });

if (!values["skip-frontend-build"]) sh("npm", ["run", "build", "-w", "@shipwake/frontend"]);
if (!existsSync(join(ROOT, "frontend", "dist", "index.html")))
  throw new Error("frontend/dist is missing: npm run build");

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

// the server and CLI, every npm dependency inlined (backend/tsdown.config.ts)
sh("npx", ["tsdown", "--log-level", "warn"], join(ROOT, "backend"), { SHIPWAKE_BUNDLE_LIB: join(stage, "lib") });
copy("backend/src/services/demo-data.json", "lib/demo-data.json");

copy("release/bin/shipwake", "bin/shipwake");
chmodSync(join(stage, "bin", "shipwake"), 0o755);
copy("frontend/dist", "frontend/dist");
// Drizzle 1.0 migrations are one folder each with migration.sql (no journal); the snapshots are for drizzle-kit only
const migrations = join(ROOT, "backend", "src", "db", "migrations");
for (const dir of readdirSync(migrations)) {
  copy(`backend/src/db/migrations/${dir}/migration.sql`, `migrations/${dir}/migration.sql`);
}
copy("seed/aliases.toml", "seed/aliases.toml");
copy("schema/entry.schema.json", "schema/entry.schema.json");
// product skills only: never the dev skills of .agents/ or .claude/
for (const skill of readdirSync(join(ROOT, "skills")).filter((s) => s.startsWith("shipwake-"))) {
  copy(`skills/${skill}`, `skills/${skill}`);
}
copy("LICENSE", "LICENSE");
copy("release/README.md", "README.md");
writeFileSync(join(stage, "VERSION"), `${version}\n`);

const archive = join(out, `${name}.tar.gz`);
rmSync(archive, { force: true });
sh("tar", ["-czf", archive, "-C", out, name]);
rmSync(stage, { recursive: true });

cpSync(join(ROOT, "install.sh"), join(out, "install.sh"));
chmodSync(join(out, "install.sh"), 0o755);
const sums = [archive, join(out, "install.sh")]
  .map((f) => `${createHash("sha256").update(readFileSync(f)).digest("hex")}  ${basename(f)}`)
  .join("\n");
writeFileSync(join(out, "SHA256SUMS"), `${sums}\n`);

console.log(`${archive}\n${join(out, "install.sh")}\n${join(out, "SHA256SUMS")}`);
