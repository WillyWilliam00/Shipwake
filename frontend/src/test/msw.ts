import { setupServer } from "msw/node";

/** API mocks for tests: each test adds its handlers with `server.use(...)`. */
export const server = setupServer();
