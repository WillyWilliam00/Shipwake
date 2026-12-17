// Request guards and the error shape shared by every route.
import type { ApiError, ErrorCode, Role, Who } from "@shipwake/shared";
import { zValidator } from "@hono/zod-validator";
import type { Context, MiddlewareHandler, ValidationTargets } from "hono";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ZodType } from "zod";
import { formatIssues } from "../services/entries.ts";
import { ShipwakeError } from "../services/errors.ts";
import type { AppState } from "./state.ts";

export interface AppEnv {
  Bindings: { incoming?: { socket?: { remoteAddress?: string } } };
  Variables: { role: Role; who: Who };
}

const STATUS: Record<ErrorCode, ContentfulStatusCode> = {
  invalid: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  too_large: 413,
  unsupported_media_type: 415,
  unknown_host: 421,
  internal: 500,
  upstream: 502,
};

const errorBody = (code: ErrorCode, message: string, details?: string[]): ApiError => ({
  error: { code, message, ...(details ? { details } : {}) },
});

export const fail = (c: Context, code: ErrorCode, message: string, details?: string[]) =>
  c.json(errorBody(code, message, details), STATUS[code]);

/** zValidator with Shipwake's error shape: 400 `invalid`, with one `path: message` per issue. */
export const validate = <Target extends keyof ValidationTargets, Schema extends ZodType>(
  target: Target,
  schema: Schema,
) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const details = formatIssues(result.error, target);
      return c.json(errorBody("invalid", details.join("; "), details), 400);
    }
  });

/** The caller's address: the socket's (Node server), loopback when there is none (tests through testClient). */
const remoteAddress = (c: Context<AppEnv>) => c.env?.incoming?.socket?.remoteAddress ?? "127.0.0.1";

const originHost = (origin: string) => {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return "";
  }
};

const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Every /api request: the Host header must be one of this machine's names (DNS rebinding: loopback is trusted), the
 * caller must have a role, and writes must come from this origin with a JSON body, if any (CSRF).
 */
export const guard = (state: AppState): MiddlewareHandler<AppEnv> =>
  createMiddleware<AppEnv>(async (c, next) => {
    // the Node adapter builds the URL from the Host header
    const hostPort = new URL(c.req.url).host.toLowerCase();
    const host = hostPort.replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
    if (state.hosts && !state.hosts.has(host)) return fail(c, "unknown_host", "unknown host");
    const [role, who] = state.role(remoteAddress(c));
    if (role === "none") {
      return fail(c, "forbidden", "shipwake: this device is not allowed. Ask the owner to allow other tailnet users.");
    }
    c.set("role", role);
    c.set("who", who);
    if (WRITE.has(c.req.method)) {
      // browsers send Origin on every cross-site write; it must be this very host ("null" never is)
      const origin = c.req.header("origin");
      if (origin !== undefined && originHost(origin) !== hostPort) {
        return fail(c, "forbidden", "cross-origin request refused");
      }
      // a form can post without CORS but never as JSON; bodyless writes (approve, install) send no Content-Type
      const type = c.req.header("content-type");
      const hasBody = Number(c.req.header("content-length") ?? 0) > 0 || !!c.req.header("transfer-encoding");
      if ((type || hasBody) && !type?.toLowerCase().startsWith("application/json")) {
        return fail(c, "unsupported_media_type", "expected application/json");
      }
    }
    await next();
  });

/** Only the owner: writes and the owner's screens. */
export const ownerOnly = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("role") !== "owner") return fail(c, "forbidden", "only the owner can do this");
  await next();
});

/** Map thrown errors to the error shape; unexpected ones are logged and answered 500. */
export function onError(err: Error, c: Context<AppEnv>) {
  if (err instanceof ShipwakeError) return fail(c, err.code, err.message, err.details);
  if (err instanceof SyntaxError) return fail(c, "invalid", `invalid JSON: ${err.message}`);
  console.error(err);
  return fail(c, "internal", err.message);
}
