// Development entry point (`npm run dev`): the API on SHIPWAKE_API_PORT (8792 by default; 8790 stays free for an
// installed Shipwake), local mode (any Host header: Vite's proxy forwards the browser's), with the development config and database (see dev-env.ts). A new development
// database starts with the demo data.
import "../dev-env.ts";
import { existsSync } from "node:fs";
import { buildDemo } from "../services/demo.ts";
import { dbPath } from "../system/config.ts";
import { resolveNetwork } from "../system/network.ts";
import { serve } from "./serve.ts";

const port = Number(process.env.SHIPWAKE_API_PORT ?? 8792);
if (!existsSync(dbPath())) buildDemo(dbPath());
const running = await serve({ dbFile: dbPath(), port, network: resolveNetwork("local"), anyHost: true });
console.log(`Shipwake API on ${running.urls[0]}api (database ${dbPath()})`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void running.stop().then(() => process.exit(0)));
}
