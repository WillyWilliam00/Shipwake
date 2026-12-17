// What other workspaces may import from the backend: types only (`import type`). The frontend's integration tests
// also use `@shipwake/backend/testing` (the real API on a temporary demo database).
export type { AppType } from "./server/app.ts";
