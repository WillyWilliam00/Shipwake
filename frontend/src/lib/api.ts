import type { AppType } from "@devlog/backend";
import { apiErrorSchema } from "@devlog/shared";
import { hc } from "hono/client";

/** Typed client for the devlog API. Only query hooks in `src/features/*` use it. */
export const api = hc<AppType>(globalThis.location.origin).api;

/** An API error: the message of devlog's error shape (`{ error: { code, message } }`) and the HTTP status. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface Reply {
  ok: boolean;
  status: number;
  statusText: string;
  json(): Promise<unknown>;
}

/** Await an `api` call, throw an ApiError when it failed, and validate the body with a schema from @devlog/shared. */
export async function read<T>(request: Promise<Reply>, schema: { parse(data: unknown): T }): Promise<T> {
  const res = await request;
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = apiErrorSchema.safeParse(body);
    const { code, message } = parsed.success
      ? parsed.data.error
      : { code: "internal", message: res.statusText || `HTTP ${res.status}` };
    throw new ApiError(res.status, code, message);
  }
  return schema.parse(body);
}
