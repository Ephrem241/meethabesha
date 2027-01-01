/** Build version for the service worker (see public/sw.js). Fixed at build time. */
// Cloudflare puts the branch name here on builds started by hand; only a real commit hash changes with each version.
const commit = [process.env.WORKERS_CI_COMMIT_SHA, process.env.GITHUB_SHA].find((sha) => /^[0-9a-f]{40}$/.test(sha ?? ""));
const VERSION = commit?.slice(0, 12) ?? process.env.NEXT_PUBLIC_APP_VERSION ?? String(Date.now());

export const dynamic = "force-static";

export function GET() {
  return new Response(`self.__APP_VERSION = ${JSON.stringify(VERSION)};\n`, {
    headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
