// Listening: on 127.0.0.1 and the Tailscale IPv4, or on 127.0.0.1 alone in local mode (never 0.0.0.0). Serves /api
// and, when the web UI was built (frontend/dist), its files with an SPA fallback.
import { readFile } from "node:fs/promises";
import type { Server } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { createAdaptorServer } from "@hono/node-server";
import { Hono } from "hono";
import { closeDb, openDb } from "../db/client.ts";
import { WEB_DIST } from "../system/paths.ts";
import { urlsFor, type Network } from "../system/network.ts";
import { createApp } from "./app.ts";
import { fail, guard, type AppEnv } from "./http.ts";
import { AppState, type StateOptions } from "./state.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

/** The API plus the built web UI: a file of `webDir` when it exists, else index.html (client-side routes). */
export function createServerApp(state: AppState, webDir = WEB_DIST) {
  const root = normalize(webDir);
  return new Hono<AppEnv>()
    .use(async (c, next) => {
      await next();
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) c.header(k, v);
      if (c.req.path.startsWith("/api/")) c.header("Cache-Control", "no-store");
    })
    .route("/", createApp(state))
    .get("*", guard(state), async (c) => {
      if (c.req.path === "/api" || c.req.path.startsWith("/api/")) return fail(c, "not_found", "not found");
      const path = normalize(join(root, decodeURIComponent(c.req.path)));
      if (!path.startsWith(root + sep)) return c.text("not found", 404);
      for (const file of [path, join(root, "index.html")]) {
        try {
          const body = await readFile(file);
          const cache = file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
          return c.body(body, 200, {
            "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
            "Cache-Control": cache,
          });
        } catch {
          // not a file: try the next one
        }
      }
      return c.text("The web UI is not built yet (npm run build). The API is at /api.", 404);
    });
}

export interface Running {
  urls: string[];
  network: Network;
  servers: Server[];
  state: AppState;
  stop: () => Promise<void>;
}

export interface ServeOptions extends Omit<StateOptions, "db" | "network" | "hosts" | "urls"> {
  port: number;
  network: Network;
  webDir?: string;
  /** Answer any Host header: only for the development server, which listens on 127.0.0.1 behind Vite's proxy. */
  anyHost?: boolean;
}

/** Open the database and listen on every address of `network`; `stop` closes connections, then the database. */
export async function serve(opts: ServeOptions): Promise<Running> {
  const { port, network, webDir, anyHost, ...stateOpts } = opts;
  const urls = urlsFor(network, port);
  const db = openDb(opts.dbFile); // migrates (with a backup) after an upgrade
  const state = new AppState({
    ...stateOpts,
    db,
    network: network.mode,
    hosts: anyHost ? null : new Set(network.hosts),
    urls,
  });
  const app = createServerApp(state, webDir);
  const servers: Server[] = [];
  try {
    for (const address of network.addresses) {
      const server = createAdaptorServer({ fetch: app.fetch }) as Server;
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, address, () => resolve());
      });
      servers.push(server);
    }
  } catch (e) {
    for (const s of servers) s.close();
    closeDb(db);
    throw e;
  }
  const stop = async () => {
    await Promise.all(
      servers.map(
        (s) =>
          new Promise<void>((done) => {
            s.close(() => done());
            s.closeAllConnections(); // keep-alive connections would otherwise hold close() open
          }),
      ),
    );
    closeDb(db);
  };
  return { urls, network, servers, state, stop };
}
