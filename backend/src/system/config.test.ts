import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempDir } from "../test-helpers.ts";
import { defaultConfig, loadConfig, saveConfig } from "./config.ts";
import { changelogSince, compareVersions } from "./release.ts";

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
    expect(readFileSync(path, "utf8")).toMatch(/^# devlog configuration/);
  });

  it("keeps defaults for missing keys and values of the wrong type", () => {
    const path = join(tempDir(), "config.toml");
    writeFileSync(path, 'github_user = "jdoe"\nport = "high"\nchannel = "nightly"\nunknown = 1\n');
    expect(loadConfig(path)).toEqual({ ...defaultConfig(), github_user: "jdoe" });
    expect(loadConfig(join(tempDir(), "missing.toml"))).toEqual(defaultConfig());
  });
});

describe("versions", () => {
  it("compares versions and lists newer release notes", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("v1.2.3", "1.2.3")).toBe(0);
    const changelog =
      "# Changelog\n\n## [0.3.0](https://x) (2026-12-20)\n\n### Features\n\n* c\n\n## [0.2.0](https://x) (2026-12-18)\n\n* b\n\n## 0.1.0 (2026-12-15)\n\n* a\n";
    expect(changelogSince(changelog, "0.1.0").map((c) => c.version)).toEqual(["0.3.0", "0.2.0"]);
    expect(changelogSince(changelog, "0.2.0")[0].notes).toMatch(/Features/);
  });
});
