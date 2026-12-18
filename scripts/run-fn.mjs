#!/usr/bin/env node
/**
 * Runs one backend function from convex/ against the database in .env.local,
 * the way `npx convex run` used to:
 *
 *   npm run fn -- plans:seedDefaults
 *   npm run fn -- users:grantRole '{"email":"you@example.com","role":"super_admin"}'
 *
 * Internal functions are allowed. There is only one database (production), so
 * this changes live data. Jobs the function schedules are run by /api/cron
 * within a minute.
 */
import { createJiti } from "jiti";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const [name, rawArgs = "{}"] = process.argv.slice(2);
if (!name || !/^[\w/]+:\w+$/.test(name)) {
  console.error('Usage: npm run fn -- <module:function> [\'{"json":"args"}\']\nExample: npm run fn -- plans:seedDefaults');
  process.exit(2);
}
let args;
try {
  args = JSON.parse(rawArgs);
} catch {
  console.error("Arguments must be JSON, e.g. '{\"email\":\"you@example.com\"}'.");
  process.exit(2);
}

for (const file of [".env.local", ".env.development.local"]) {
  if (existsSync(root + file)) process.loadEnvFile(root + file);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Add it to .env.local.");
  process.exit(2);
}
console.error(`Running ${name} on ${new URL(process.env.DATABASE_URL).hostname}`);

const jiti = createJiti(import.meta.url, { alias: { "@": root } });
const { run } = await jiti.import(root + "lib/server/runtime/runtime.ts");
try {
  const result = await run(name, args, { visibility: "internal" });
  console.log(JSON.stringify(result ?? null, null, 2));
  process.exit(0); // the connection pool would otherwise keep the process alive
} catch (e) {
  console.error(e?.data ? JSON.stringify(e.data) : e);
  process.exit(1);
}
