import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempDir } from "../test-helpers.ts";
import { defaultConfig, loadConfig, saveConfig } from "./config.ts";

describe("config", () => {
  it("round-trips through TOML, quotes and backslashes included", () => {
    const path = join(tempDir(), "config.toml");
    const cfg = {
      ...defaultConfig(),
      github_user: "jdoe",
      exclude_repos: ['acme/"quoted"-*', "a\\b"],
      others: "none" as const,
    };
    saveConfig(cfg, path);
    expect(loadConfig(path)).toEqual(cfg);
    expect(readFileSync(path, "utf8")).toMatch(/^# Shipwake configuration/);
  });

  it("keeps defaults for missing keys and values of the wrong type", () => {
    const path = join(tempDir(), "config.toml");
    writeFileSync(path, 'github_user = "jdoe"\nport = "high"\nunknown = 1\n');
    expect(loadConfig(path)).toEqual({ ...defaultConfig(), github_user: "jdoe" });
    expect(loadConfig(join(tempDir(), "missing.toml"))).toEqual(defaultConfig());
  });
});
