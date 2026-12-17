import { healthSchema } from "@shipwake/shared";
import { Hono } from "hono";

export const healthRoutes = new Hono().get("/", (c) => c.json(healthSchema.parse({ status: "ok" })));
