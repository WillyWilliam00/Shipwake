import type { AppType } from "@shipwake/backend";
import { apiErrorSchema } from "@shipwake/shared";
import { hc } from "hono/client";

let transport: typeof fetch = (input, init) => fetch(input, init);

/**
 * Where API requests go: the network by default. The integration tests pass the real Hono app's `app.request` so the
 * UI talks to the backend in the same process.
 */
export function setApiTransport(next: typeof fetch) {
  transport = next;
}

/** Typed client for the Shipwake API. Only query hooks in `src/features/*` use it. */
export const api = hc<AppType>(globalThis.location.origin, {
  fetch: (...args: Parameters<typeof fetch>) => transport(...args),
}).api;

/** An API error: the message of Shipwake's error shape (`{ error: { code, message } }`) and the HTTP status. */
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

/** Await an `api` call, throw an ApiError when it failed, and validate the body with a schema from @shipwake/shared. */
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
