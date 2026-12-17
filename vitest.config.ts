// Vitest for the root tooling: the Claude Code hooks (.claude/hooks) and the scripts. The workspaces have their own.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [".claude/hooks/**/*.test.ts", "scripts/**/*.test.ts"],
  },
});
