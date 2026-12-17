import { z } from "zod";

/** Error codes of the API (and of `--json` CLI errors where they apply). */
export const ERROR_CODES = [
  "invalid", // 400: the input does not validate, or the request cannot apply (unknown technology, …)
  "forbidden", // 403: the caller's role does not allow it, or a cross-origin write
  "not_found", // 404
  "conflict", // 409: e.g. a collection is already running
  "unknown_host", // 421: the Host header is not one of this machine's names (DNS rebinding guard)
  "unsupported_media_type", // 415: a write without a JSON body
  "too_large", // 413
  "upstream", // 502: gh or the Shipwake CLI child process failed
  "internal", // 500
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Every API error has this shape. `details` holds validation issues (`path: message`) when there are any. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.array(z.string()).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
