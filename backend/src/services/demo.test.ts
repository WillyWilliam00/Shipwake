import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { closeDb, openDb } from "../db/client.ts";
import { learnings } from "../db/schema.ts";
import { rows, tempDir } from "../test-helpers.ts";
import { queueCounts } from "./collect.ts";
import { buildDemo } from "./demo.ts";
import { report, toMarkdown } from "./report.ts";

describe("demo database", () => {
  it("builds invented data, with a repository awaiting approval, and a deterministic report", () => {
    const path = join(tempDir(), "demo.db");
    expect(buildDemo(path).tasks).toBeGreaterThanOrEqual(10);
    expect(buildDemo(path).tasks).toBeGreaterThanOrEqual(10); // rebuilding replaces it
    const db = openDb(path);
    try {
      expect(rows(db, learnings)).toBeGreaterThanOrEqual(5);
      expect(queueCounts(db)).toMatchObject({ pending: 2, awaiting_approval: 4 });
      const since = new Date(Date.now() - 86400_000);
      const md = toMarkdown(report(db, since));
      expect(md).toBe(toMarkdown(report(db, since)));
      expect(md).toMatch(/^# Shipwake report since/);
      expect(toMarkdown(report(db, new Date(Date.now() - 365 * 86400_000)))).toMatch(
        /## New technologies to review\n\n- ISML, pino, zsh/,
      );
    } finally {
      closeDb(db);
    }
  });
});
