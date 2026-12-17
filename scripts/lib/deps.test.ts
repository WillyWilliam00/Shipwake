import { describe, expect, it } from "vitest";
import { dependencyChanges, unrecordedChanges } from "./deps.ts";

const pkg = (dependencies: Record<string, string>, devDependencies: Record<string, string> = {}) => ({
  name: "@shipwake/example",
  dependencies,
  devDependencies,
});

describe("dependency changes", () => {
  it("ignores version bumps", () => {
    expect(dependencyChanges(pkg({ zod: "^4.6.0" }), pkg({ zod: "^4.7.1" }))).toEqual([]);
  });

  it("lists added, removed and moved packages", () => {
    expect(dependencyChanges(pkg({ zod: "^4" }), pkg({ zod: "^4", "left-pad": "^1" }))).toEqual([
      "+dependencies:left-pad",
    ]);
    expect(dependencyChanges(pkg({ zod: "^4", hono: "^5" }), pkg({ zod: "^4" }))).toEqual(["-dependencies:hono"]);
    expect(dependencyChanges(pkg({ vitest: "^5" }), pkg({}, { vitest: "^5" }))).toEqual([
      "+devDependencies:vitest",
      "-dependencies:vitest",
    ]);
  });

  it("treats a new or deleted package.json as adding or removing all its dependencies", () => {
    expect(dependencyChanges(undefined, pkg({ zod: "^4" }))).toEqual(["+dependencies:zod"]);
    expect(dependencyChanges(pkg({ zod: "^4" }), undefined)).toEqual(["-dependencies:zod"]);
  });
});

describe("unrecordedChanges", () => {
  const added = { file: "backend/package.json", before: pkg({}), after: pkg({ "left-pad": "^1" }) };
  const bumped = {
    file: "package.json",
    before: pkg({}, { eslint: "^10.0.0" }),
    after: pkg({}, { eslint: "^10.1.0" }),
  };

  it("blocks a new package without a change to decisions.md", () => {
    expect(unrecordedChanges([added], ["backend/package.json", "package-lock.json"])).toEqual([
      "backend/package.json: +dependencies:left-pad",
    ]);
  });

  it("allows a new package recorded in decisions.md", () => {
    expect(unrecordedChanges([added], ["backend/package.json", "docs/agents/decisions.md"])).toEqual([]);
  });

  it("allows a Dependabot-style version bump", () => {
    expect(unrecordedChanges([bumped], ["package.json", "package-lock.json"])).toEqual([]);
  });
});
