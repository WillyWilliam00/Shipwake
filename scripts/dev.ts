// `npm run dev`: the backend in watch mode and Vite (which proxies /api to it), stopped together.
// Ports: DEVLOG_API_PORT (8792) and DEVLOG_WEB_PORT (8793). 8790 stays free for an installed devlog.
import { spawn, type ChildProcess } from "node:child_process";

const children: ChildProcess[] = [];
let stopping = false;

function stop(code: number) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  process.exitCode = code;
}

for (const workspace of ["@devlog/backend", "@devlog/frontend"]) {
  const child = spawn("npm", ["run", "dev", "-w", workspace], { stdio: "inherit" });
  child.on("exit", (code) => stop(code ?? 1));
  children.push(child);
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
