// Shared by the API tests.
import { join } from "node:path";
import { defaultConfig, saveConfig } from "../system/config.ts";
import { memoryDb, tempDir } from "../test-helpers.ts";
import { AppState, type StateOptions } from "./state.ts";

/** An API state on a migrated in-memory database, with a config file in a temporary folder and no real tailscale or CLI. */
export function testState(opts: Partial<StateOptions> = {}): AppState {
  const dir = tempDir("shipwake-api-");
  const cfgFile = join(dir, "config.toml");
  if (!opts.cfgFile)
    saveConfig(
      { ...defaultConfig(), owner_login: "owner@example.com", github_user: "jdoe", setup_done: true },
      cfgFile,
    );
  return new AppState({
    db: memoryDb(),
    dbFile: join(dir, "unused.db"),
    cfgFile,
    network: "local",
    runCli: () => Promise.reject(new Error("no CLI in tests")),
    ...opts,
  });
}

/** Bindings that make a request come from `ip` (the Node server passes the socket the same way). */
export const from = (ip: string) => ({ incoming: { socket: { remoteAddress: ip } } });
