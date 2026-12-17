// Vitest for the root tooling: the agent hooks (scripts/agent-hooks) and the other scripts. The workspaces have their own.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["scripts/**/*.test.ts"],
  },
});
