#!/usr/bin/env node
/**
 * Uploads sample photos for the DEMO profiles (isDemo) into Convex: the dev
 * deployment in .env.local by default, or production with --prod.
 *
 * Usage: node scripts/seed-demo-photos.mjs <folder> [--prod]
 *
 * The folder holds the ORIGINAL photos, named after each demo profile:
 *   selam.jpg  dawit.jpg  hanna.jpg ...
 * Extra photos for the same profile: selam-2.jpg, selam-3.jpg.
 * Faces are blurred on the server after upload (convex/imaging), exactly as
 * for photos uploaded in /admin; photos stay hidden until that has run.
 */
import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const prod = args.includes("--prod");
const folder = args.find((a) => !a.startsWith("--"));
if (!folder) {
  console.error("Usage: node scripts/seed-demo-photos.mjs <folder> [--prod]");
  process.exit(1);
}

const TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
// Call the Convex CLI through node directly (no shell), so JSON arguments survive on every platform.
const CONVEX_CLI = fileURLToPath(new URL("../node_modules/convex/bin/main.js", import.meta.url));

function convexRun(fn, args = {}) {
  const out = execFileSync(process.execPath, [CONVEX_CLI, "run", ...(prod ? ["--prod"] : []), fn, JSON.stringify(args)], { encoding: "utf8" });
  return JSON.parse(out.trim());
}

async function upload(path) {
  const type = TYPES[extname(path).toLowerCase()];
  if (!type) throw new Error(`Unsupported file type: ${path}`);
  const url = convexRun("seed:generateUploadUrl");
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": type }, body: await readFile(path) });
  if (!res.ok) throw new Error(`Upload failed for ${path}: HTTP ${res.status}`);
  return (await res.json()).storageId;
}

// Pre-blurred copies from the old workflow are ignored: blurring now always happens on the server.
const files = (await readdir(folder)).filter((f) => TYPES[extname(f).toLowerCase()] && !f.includes(".blurred.")).sort();
const byProfile = new Map();
for (const f of files) {
  const base = f.slice(0, -extname(f).length);
  const name = base.replace(/-\d+$/, "");
  const displayName = name.charAt(0).toUpperCase() + name.slice(1);
  if (!byProfile.has(displayName)) byProfile.set(displayName, []);
  byProfile.get(displayName).push(join(folder, f));
}

for (const [displayName, paths] of byProfile) {
  const uploaded = [];
  for (const path of paths) uploaded.push({ storageId: await upload(path) });
  console.log(convexRun("seed:attachDemoPhotos", { displayName, photos: uploaded }));
}
