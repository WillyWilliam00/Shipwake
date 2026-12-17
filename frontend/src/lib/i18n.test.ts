import { describe, expect, it } from "vitest";
import { t } from "./i18n";

describe("t", () => {
  it("interpolates like i18next", () => {
    expect(t("merge.done", { merged: "Vaul", into: "Vault" })).toBe("Merged Vaul into Vault.");
  });

  it("picks the plural form from count", () => {
    expect(t("task.learnings", { count: 1 })).toBe("1 learning");
    expect(t("task.learnings", { count: 3 })).toBe("3 learnings");
  });
});
