# backend (@devlog/backend): rules for agents

The Node server and the CLI: Hono with Zod validation, Drizzle ORM on `node:sqlite`. Read the root
[AGENTS.md](../AGENTS.md) first. Load the Drizzle skill through Intent before touching `src/db/` or `drizzle.config.ts`
(`npm exec --no -- intent load drizzle-kit#drizzle` at the root).

## Layout

| Path                  | What goes there                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `src/server/app.ts`   | The Hono app, routes chained so that `export type AppType` carries every route to the `hc` client. |
| `src/server/routes/`  | One file per area (`health.ts`, `tasks.ts`, `tech.ts`, …), mounted in `app.ts`.                    |
| `src/server/`         | Also auth (roles: owner, reader) and the dev entry point `main.ts`.                                |
| `src/services/`       | Business logic, used by both the routes and the CLI.                                               |
| `src/db/`             | `schema.ts` (Drizzle tables), `client.ts` (node:sqlite), `migrations/` (drizzle-kit).              |
| `src/cli/commands/`   | One file per CLI command.                                                                          |
| `src/github/`         | The `gh` wrapper (retries, rate limits) and repository discovery; queueing is in services.         |
| `src/system/`         | Tailscale, network, release and update, skills install.                                            |
| `src/index.ts`        | What other workspaces may import: types only (`AppType`).                                          |
| `src/dev.ts`          | `npm run devlog`: the CLI with the development defaults of `src/dev-env.ts` (data in `.dev/`).     |
| `src/test-helpers.ts` | Invented entries, in-memory databases, temporary folders (`server/test-state.ts`: an API state).   |

## Rules

- **Layering: routes -> services -> db.** Routes parse and validate input, call a service and shape the response.
  Services hold the logic and are the only callers of the database. CLI commands call services too, never the
  database directly. A service never imports from `server/` or `cli/`.
- **Drizzle for every query.** Use the query builder or relational queries. Raw `sql` only for FTS5 (`MATCH`, `bm25`,
  `snippet`) and for fragments inside Drizzle queries, and always with a declared result type
  (``db.all<{ id: number }>(sql`…`)``, ``sql<number>`…` ``). Pass values as parameters, never by string concatenation.
- **Schema.** Every table is defined in `src/db/schema.ts`. FTS5 virtual tables and their triggers are not
  expressible in the schema: they go in a custom drizzle-kit migration (`npx drizzle-kit generate --custom --name …`
  in `backend/`). Migrations are generated, forward-only and never edited once released.
- **Zod at every route.** Validate params, query and JSON bodies with `zValidator` from `@hono/zod-validator`, with
  schemas from `@devlog/shared` when the frontend uses them too. Responses are typed from the same schemas.
- **Routes are chained** (`new Hono().get(…).post(…)`) and mounted with `.route()` in `app.ts`, so `AppType` stays
  complete; the frontend sees only that type.
- **node:sqlite only.** No native modules (no better-sqlite3). The driver is `drizzle-orm/node-sqlite`; its queries
  are synchronous under the hood. WAL mode, foreign keys on.
- **Never imports the frontend** (ESLint enforces it). Shared types and schemas live in `@devlog/shared`.
- **Erasable TypeScript** (Node type stripping in dev; tsdown bundles for releases in phase 3): no enums, namespaces or
  parameter properties; local imports end in `.ts`.
- **Tests** next to the code (`*.test.ts`) with Vitest: routes through `testClient` from `hono/testing`, databases
  `:memory:` or in a temporary folder removed after the test. Invented data only.
