// Builds the site for Cloudflare Workers into .open-next (`npm run cf:build`).
import { spawnSync } from "node:child_process";

const r = spawnSync("npx opennextjs-cloudflare build", { stdio: "inherit", shell: true, env: { ...process.env, DEPLOY_TARGET: "cloudflare" } });
process.exit(r.status ?? 1);
