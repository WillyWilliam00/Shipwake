// For the frontend's integration tests only: the real API in the same process, on a temporary copy of the demo data.
// Never imported by the app (the frontend imports only `type { AppType }` from "@shipwake/backend").
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./server/app.ts";
import { AppState } from "./server/state.ts";
import { closeDb, openDb } from "./db/client.ts";
import { buildDemo } from "./services/demo.ts";
import { add } from "./services/entries.ts";
import { defaultConfig, saveConfig } from "./system/config.ts";

export interface DemoApi {
  /** Answer a request like the server would (pass it as the hc client's `fetch`). */
  request: typeof fetch;
  /** Record an entry through the service `shipwake add` uses, as an agent would. */
  record: (entry: unknown) => ReturnType<typeof add>;
  /** Close the database and remove the temporary folder. */
  close: () => void;
}

/** The API on a new demo database in a temporary folder, the caller being the owner (local mode). */
export function demoApi(): DemoApi {
  const dir = mkdtempSync(join(tmpdir(), "shipwake-it-"));
  const dbFile = join(dir, "shipwake.db");
  const cfgFile = join(dir, "config.toml");
  buildDemo(dbFile);
  saveConfig({ ...defaultConfig(), github_user: "alex-at-northwind", setup_done: true }, cfgFile);
  const db = openDb(dbFile);
  const state = new AppState({
    db,
    dbFile,
    cfgFile,
    network: "local",
    runCli: () => Promise.reject(new Error("no CLI in tests")),
  });
  const app = createApp(state);
  return {
    request: (input, init) => Promise.resolve(app.request(input instanceof URL ? input.href : input, init)),
    record: (entry) => add(db, entry),
    close: () => {
      closeDb(db);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
