import type { ErrorCode } from "@devlog/shared";

/** An error the caller can act on: the API answers it with its code, the CLI prints its message. */
export class DevlogError extends Error {
  readonly code: ErrorCode;
  /** Validation issues, one `path: message` each. */
  readonly details: string[] | undefined;

  constructor(code: ErrorCode, message: string, details?: string[]) {
    super(message);
    this.name = "DevlogError";
    this.code = code;
    this.details = details;
  }
}

export const invalid = (message: string, details?: string[]) => new DevlogError("invalid", message, details);
export const notFound = (message: string) => new DevlogError("not_found", message);
