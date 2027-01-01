/** Build version for the service worker (see public/sw.js). Fixed at build time. */
const VERSION = (process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA ?? process.env.NEXT_PUBLIC_APP_VERSION ?? String(Date.now())).slice(0, 12);

export const dynamic = "force-static";

export function GET() {
  return new Response(`self.__APP_VERSION = ${JSON.stringify(VERSION)};\n`, {
    headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
