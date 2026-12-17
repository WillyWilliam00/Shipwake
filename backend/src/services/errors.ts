import type { ErrorCode } from "@shipwake/shared";

/** An error the caller can act on: the API answers it with its code, the CLI prints its message. */
export class ShipwakeError extends Error {
  readonly code: ErrorCode;
  /** Validation issues, one `path: message` each. */
  readonly details: string[] | undefined;

  constructor(code: ErrorCode, message: string, details?: string[]) {
    super(message);
    this.name = "ShipwakeError";
    this.code = code;
    this.details = details;
  }
}

export const invalid = (message: string, details?: string[]) => new ShipwakeError("invalid", message, details);
export const notFound = (message: string) => new ShipwakeError("not_found", message);
