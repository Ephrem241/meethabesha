import { siteConfig } from "./site";

/**
 * The only URLs a profile photo may be shown from: this site's signed
 * `/api/h/img?t=` endpoint (convex/images.ts, served by app/api/h), which
 * serves customers the server-made face-blurred derivative and re-checks
 * access on every request. Anything else (raw storage URLs, other hosts,
 * data: URIs) is refused, so no alternate URL or image component can bypass
 * the blur. `blob:` is allowed for local previews of files a staff member is
 * uploading.
 */
export const PROTECTED_IMAGE_PATH = "/api/h/img";

/** Origins signed image URLs may come from: the site's public address, and the one this page is on. */
export function imageOrigins(): string[] {
  const out = [new URL(siteConfig.url).origin];
  if (typeof window !== "undefined") out.push(window.location.origin);
  return out;
}

export function isProtectedImageUrl(src: string | null | undefined, origins: string[] = imageOrigins()): src is string {
  if (!src) return false;
  if (src.startsWith("blob:")) return true;
  let u: URL;
  try {
    u = new URL(src);
  } catch {
    return false;
  }
  return origins.includes(u.origin) && u.pathname === PROTECTED_IMAGE_PATH && !!u.searchParams.get("t");
}
