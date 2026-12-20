// Starts the local Swiggy MCP stub (:8787) and the app (:3000) together.
import { spawn } from "node:child_process";

const run = (name, file, env = {}) => {
  const p = spawn(process.execPath, [file], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  const tag = (d) => d.toString().trimEnd().split("\n").map((l) => `[${name}] ${l}`).join("\n");
  p.stdout.on("data", (d) => console.log(tag(d)));
  p.stderr.on("data", (d) => console.error(tag(d)));
  return p;
};

const mock = run("mock", "mock-swiggy/server.js");
setTimeout(() => {
  const app = run("app", "src/server/index.js", { SWIGGY_MODE: "mock" });
  const stop = () => { app.kill(); mock.kill(); process.exit(0); };
  process.on("SIGINT", stop); process.on("SIGTERM", stop);
}, 800);
