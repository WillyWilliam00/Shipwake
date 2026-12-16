// Development entry point: serves the API on DEVLOG_API_PORT (8792 by default; 8790 stays free for an installed devlog).
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const port = Number(process.env.DEVLOG_API_PORT ?? 8792);
const server = serve({ fetch: createApp().fetch, port, hostname: "127.0.0.1" }, (info) => {
  console.log(`devlog API on http://127.0.0.1:${info.port}/api`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
