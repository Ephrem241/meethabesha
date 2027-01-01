import { getCloudflareContext } from "@opennextjs/cloudflare";

/** True in the Cloudflare Workers build (`npm run cf:build`); inlined at build time by next.config.ts. */
export const ON_CLOUDFLARE = process.env.DEPLOY_TARGET === "cloudflare";

type Service = { fetch: (req: Request) => Promise<Response> };
type Context = { env: { BLUR?: Service }; ctx: object };

/** The current request's Worker bindings and context, or null outside a Worker (Node, tests, the build itself). */
export function cloudflare(): Context | null {
  if (!ON_CLOUDFLARE) return null;
  try {
    return getCloudflareContext() as unknown as Context;
  } catch {
    return null; // static pages rendered during the build
  }
}
