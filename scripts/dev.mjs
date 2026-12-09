// Runs the API and the Vite dev server together with one command.
import { spawn } from "node:child_process";

const children = [
  spawn("npx", ["tsx", "watch", "server/index.ts"], {
    stdio: "inherit",
    shell: true,
    env: process.env,
  }),
  spawn("npx", ["vite"], { stdio: "inherit", shell: true, env: process.env }),
];

const shutdown = () => {
  for (const child of children) child.kill();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
