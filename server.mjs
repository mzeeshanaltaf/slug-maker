// The mini-app: GET /health, GET /build-id, GET /slug?text=...
// Usage: node server.mjs --port <port>
//
// Test knobs (env):
//   MINI_BUILD_ID     report this build id instead of BUILD_ID
//   MINI_CRASH=1      exit with code 3 before listening
//   MINI_UNHEALTHY=1  answer /health with 503
//   MINI_GRANDCHILD=1 start a long-running child process (to prove tree kill)
//   HOST              address to listen on (0.0.0.0 in a container)
//   MINI_PIDFILE      write "<pid> <grandchild pid>" to this file once listening
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { slugify } from "./src/slug.mjs";

const i = process.argv.indexOf("--port");
const port = Number(i === -1 ? process.env.PORT : process.argv[i + 1]);
if (!Number.isInteger(port) || port <= 0) {
  console.error("usage: node server.mjs --port <port>");
  process.exit(2);
}
if (process.env.MINI_CRASH === "1") {
  console.error("mini-app: crashing on purpose");
  process.exit(3);
}

let grandchild = null;
if (process.env.MINI_GRANDCHILD === "1") {
  grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
}

function dbState() {
  const db = process.env.MINI_DB;
  if (!db || !existsSync(db) || !statSync(db).isFile()) return null;
  return JSON.parse(readFileSync(db, "utf8"));
}

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/health") {
    const ok = process.env.MINI_UNHEALTHY !== "1";
    res.writeHead(ok ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok, pid: process.pid, grandchildPid: grandchild?.pid ?? null, db: dbState() }));
  } else if (url.pathname === "/build-id") {
    res.writeHead(200, { "content-type": "text/plain" });
    // The runtime contract: return the BUILD_ID the factory set.
    res.end((process.env.MINI_BUILD_ID ?? process.env.BUILD_ID ?? "unknown") + "\n");
  } else if (url.pathname === "/slug") {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end(slugify(url.searchParams.get("text") ?? ""));
  } else {
    res.writeHead(404);
    res.end("not found");
  }
});

server.listen(port, process.env.HOST ?? "127.0.0.1", () => {
  if (process.env.MINI_PIDFILE) writeFileSync(process.env.MINI_PIDFILE, `${process.pid} ${grandchild?.pid ?? ""}`.trim());
  console.log(`mini-app listening on ${port}`);
});
