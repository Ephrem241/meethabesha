import { convexUrl } from "./site";

/**
 * The only URLs a profile photo may be shown from: this deployment's signed
 * `/img?t=` endpoint (convex/images.ts), which serves customers the
 * server-made face-blurred derivative and re-checks access on every request.
 * Anything else (raw storage URLs, other hosts, data: URIs) is refused, so no
 * alternate URL or image component can bypass the blur. `blob:` is allowed
 * for local previews of files a staff member is uploading.
 */
export function convexSiteOrigin(url: string = convexUrl): string {
  const u = new URL(url);
  if (u.hostname.endsWith(".convex.cloud")) return `${u.protocol}//${u.hostname.replace(/\.convex\.cloud$/, ".convex.site")}`;
  // Local backend: the HTTP actions port is the client port + 1 (3210 -> 3211).
  if (u.port) return `${u.protocol}//${u.hostname}:${Number(u.port) + 1}`;
  return u.origin;
}

export function isProtectedImageUrl(src: string | null | undefined, siteOrigin: string = convexSiteOrigin()): src is string {
  if (!src) return false;
  if (src.startsWith("blob:")) return true;
  let u: URL;
  try {
    u = new URL(src);
  } catch {
    return false;
  }
  return u.origin === siteOrigin && u.pathname === "/img" && !!u.searchParams.get("t");
}
