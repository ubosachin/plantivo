import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const services = [
  { name: "api", filter: "@plantivo/api" },
  { name: "worker", filter: "@plantivo/worker" },
  { name: "web", filter: "@plantivo/web" },
  { name: "admin", filter: "@plantivo/admin" },
];

const children = services.map((svc) => {
  const child = spawn("pnpm", ["--filter", svc.filter, "dev"], {
    cwd: rootDir,
    stdio: "inherit",
    env: process.env,
  });
  child.on("exit", (code) => {
    if (code !== null && code !== 0) {
      console.error(`[${svc.name}] exited with code ${code}`);
    }
  });
  return child;
});

function shutdown(signal) {
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
