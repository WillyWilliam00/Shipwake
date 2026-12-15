// Run `devlog serve` in the background: systemd user unit (Linux) or launchd agent (macOS).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { linkStatus } from "./agents.ts";
import { LAUNCHER } from "./paths.ts";

export const LABEL = "dev.devlog.server";
const mac = process.platform === "darwin";
export type Runner = (cmd: string[]) => void;

export class ServiceError extends Error {}

const defaultRun: Runner = (cmd) => {
  const p = spawnSync(cmd[0], cmd.slice(1), { encoding: "utf8" });
  if (p.status !== 0) throw new ServiceError(`${cmd.join(" ")}: ${(p.stderr || p.error?.message || "").trim()}`);
};

export const unitPath = (home = homedir()) =>
  mac ? join(home, "Library", "LaunchAgents", `${LABEL}.plist`) : join(home, ".config", "systemd", "user", "devlog.service");

/** Prefer the stable ~/.local/bin/devlog link; fall back to the launcher in the clone. */
export const executable = (home = homedir()) => (linkStatus(home).linked ? linkStatus(home).path : LAUNCHER);

export function systemdUnit(exe: string): string {
  return `[Unit]
Description=devlog web server (Tailscale only)
Wants=network-online.target
After=network-online.target tailscaled.service

[Service]
ExecStart=${exe} serve
Restart=on-failure
RestartSec=15
Environment=PATH=${process.env.PATH}

[Install]
WantedBy=default.target
`;
}

export function launchdPlist(exe: string, home: string): string {
  const log = join(home, "Library", "Logs", "devlog.log");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${exe}</string><string>serve</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${process.env.PATH}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict></plist>
`;
}

const uid = () => userInfo().uid;

export function install(home = homedir(), run: Runner = defaultRun) {
  const path = unitPath(home);
  const exe = executable(home);
  mkdirSync(dirname(path), { recursive: true });
  if (mac) {
    if (existsSync(path)) try { run(["launchctl", "bootout", `gui/${uid()}/${LABEL}`]); } catch { /* not loaded */ }
    writeFileSync(path, launchdPlist(exe, home));
    run(["launchctl", "bootstrap", `gui/${uid()}`, path]);
    return { installed: path, hint: null };
  }
  writeFileSync(path, systemdUnit(exe));
  run(["systemctl", "--user", "daemon-reload"]);
  run(["systemctl", "--user", "enable", "--now", "devlog.service"]);
  return { installed: path, hint: `to keep it running after logout: sudo loginctl enable-linger ${userInfo().username}` };
}

export function uninstall(home = homedir(), run: Runner = defaultRun) {
  const path = unitPath(home);
  if (!existsSync(path)) return { removed: null };
  try {
    run(mac ? ["launchctl", "bootout", `gui/${uid()}/${LABEL}`] : ["systemctl", "--user", "disable", "--now", "devlog.service"]);
  } catch { /* already stopped */ }
  rmSync(path);
  if (!mac) run(["systemctl", "--user", "daemon-reload"]);
  return { removed: path };
}

export function restart(run: Runner = defaultRun) {
  run(mac ? ["launchctl", "kickstart", "-k", `gui/${uid()}/${LABEL}`] : ["systemctl", "--user", "restart", "devlog.service"]);
}

export const isInstalled = (home = homedir()) => existsSync(unitPath(home));

export function isRunning(): boolean {
  const p = mac ? spawnSync("launchctl", ["list", LABEL]) : spawnSync("systemctl", ["--user", "is-active", "devlog.service"], { encoding: "utf8" });
  return mac ? p.status === 0 : String(p.stdout).trim() === "active";
}
