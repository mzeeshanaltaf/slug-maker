// A stand-in end-to-end suite: starts the server on a free port and checks what a user
// sees over HTTP. Used as the `e2e` gate in the mutation and milestone tests. With BASE_URL
// set it tests that address instead of starting a server (the smoke run after a deploy), and
// leaves a stand-in screenshot in FACTORY_EVIDENCE_DIR.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

const port = await new Promise((res) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const p = s.address().port;
    s.close(() => res(p));
  });
});
const live = process.env.BASE_URL;
const child = live ? null : spawn(process.execPath, ["server.mjs", "--port", String(port)], { stdio: "ignore", env: { ...process.env, BUILD_ID: "e2e" } });
const base = live ?? `http://127.0.0.1:${port}`;
const failures = [];
try {
  let up = false;
  for (let i = 0; i < 50 && !up; i++) {
    try {
      await globalThis.fetch(`${base}/build-id`);
      up = true;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  if (!up) failures.push("the server never answered");
  else {
    const health = await globalThis.fetch(`${base}/health`);
    if (health.status !== 200) failures.push(`GET /health answered ${health.status}, expected 200`);
    const slug = await (await globalThis.fetch(`${base}/slug?text=a%20b`)).text();
    if (slug !== "a-b") failures.push(`GET /slug?text=a b answered "${slug}", expected "a-b"`);
  }
} finally {
  child?.kill();
}
if (live && process.env.FACTORY_EVIDENCE_DIR) writeFileSync(join(process.env.FACTORY_EVIDENCE_DIR, "home.png"), "a stand-in screenshot");
if (process.env.COOLIFY_API_TOKEN) failures.push("the deploy token leaked into the smoke run");
for (const f of failures) console.error(`E2E_FAIL: ${f}`);
if (failures.length) process.exitCode = 1;
else console.log("e2e: ok");
