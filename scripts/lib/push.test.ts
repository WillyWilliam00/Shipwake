import { describe, expect, it } from "vitest";
import { pushesToMain } from "./push.ts";

const sha = "a".repeat(40);
const zero = "0".repeat(40);

describe("pushesToMain", () => {
  it("finds a push to main, from any local branch, and its deletion", () => {
    expect(pushesToMain(`refs/heads/main ${sha} refs/heads/main ${zero}\n`)).toEqual(["refs/heads/main"]);
    expect(pushesToMain(`refs/heads/feature ${sha} refs/heads/main ${sha}\n`)).toEqual(["refs/heads/main"]);
    expect(pushesToMain(`(delete) ${zero} refs/heads/main ${sha}\n`)).toEqual(["refs/heads/main"]);
  });

  it("allows other branches and tags", () => {
    expect(pushesToMain(`refs/heads/main ${sha} refs/heads/feature/main ${zero}\n`)).toEqual([]);
    expect(pushesToMain(`refs/tags/v1.0.0 ${sha} refs/tags/v1.0.0 ${zero}\n`)).toEqual([]);
    expect(pushesToMain("")).toEqual([]);
  });
});
