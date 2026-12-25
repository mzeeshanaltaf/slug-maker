// runtime.prepare: write a fresh "database" where MINI_DB points (the runtime's fresh state).
import { writeFileSync } from "node:fs";

const db = process.env.MINI_DB;
if (!db) {
  console.error("prepare: MINI_DB is not set");
  process.exit(1);
}
writeFileSync(db, JSON.stringify({ fresh: true, state: process.env.FACTORY_RUNTIME_STATE }) + "\n");
console.log(`prepare: wrote ${db}`);
