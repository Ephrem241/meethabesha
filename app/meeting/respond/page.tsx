import { OwnerResponse } from "./owner-response";

/**
 * Served for /meeting/respond and, through a rewrite in next.config.ts, for
 * /meeting/respond/<token>. The page is static and token-free: the token is read
 * in the browser, so it never reaches server rendering, the HTML or the RSC payload.
 */
export const dynamic = "force-static";

export default function MeetingRespondPage() {
  return <OwnerResponse />;
}
