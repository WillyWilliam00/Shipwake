import type { AppType } from "@devlog/backend";
import { hc } from "hono/client";

/** Typed client for the devlog API. Only query hooks in `src/features/*` use it. */
export const api = hc<AppType>(globalThis.location.origin).api;
