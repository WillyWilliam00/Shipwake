import { healthSchema } from "@shipwake/shared";
import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import { testState } from "../test-state.ts";
import { createApp } from "../app.ts";

describe("GET /api/health", () => {
  it("answers ok", async () => {
    const res = await testClient(createApp(testState())).api.health.$get();
    expect(res.status).toBe(200);
    expect(healthSchema.parse(await res.json())).toEqual({ status: "ok" });
  });
});
