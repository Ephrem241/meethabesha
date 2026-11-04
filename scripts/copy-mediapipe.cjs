/**
 * Copies the MediaPipe runtime (WASM + loaders) from node_modules into
 * public/mediapipe/wasm, so the admin's browser downloads it from our own
 * domain instead of a third-party CDN. Runs before `dev` and `build`; the
 * output is gitignored. The detector models live in public/mediapipe/models
 * (committed). Used by lib/face-blur.ts.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const src = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const dest = path.join(root, "public", "mediapipe", "wasm");
// `FilesetResolver.forVisionTasks` loads one of these pairs, depending on SIMD support.
const FILES = [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm",
];

fs.mkdirSync(dest, { recursive: true });
for (const f of FILES) {
  const from = path.join(src, f);
  if (!fs.existsSync(from)) {
    throw new Error(`Missing ${from}. Run \`npm install\` first (is @mediapipe/tasks-vision installed?).`);
  }
  fs.copyFileSync(from, path.join(dest, f));
}
console.log(`Copied ${FILES.length} MediaPipe runtime files to public/mediapipe/wasm`);
