import { http, HttpResponse, type JsonBodyType } from "msw";
import { setupServer } from "msw/node";

/** API mocks for tests: each test adds its handlers with `server.use(...)`. */
export const server = setupServer();

type Method = "get" | "post" | "patch" | "delete";

/** A handler answering `path` (under /api) with `body`, typed by the caller with the API's shared types. */
export const reply = <T extends JsonBodyType>(method: Method, path: string, body: T, status = 200) =>
  http[method](`*/api${path}`, () => HttpResponse.json(body, { status }));

/** Shipwake's error shape. */
export const replyError = (method: Method, path: string, status: number, message: string) =>
  http[method](`*/api${path}`, () =>
    HttpResponse.json({ error: { code: status === 404 ? "not_found" : "invalid", message } }, { status }),
  );

/** Never answers: the loading state stays on screen. */
export const pending = (method: Method, path: string) =>
  http[method](`*/api${path}`, () => new Promise<never>(() => {}));
