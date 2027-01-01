import type { ProcessOptions, ProcessResult } from "@/convex/imaging/engine";
import { cloudflare } from "./cloudflare";

/**
 * Stands in for convex/imaging/engine.ts in the Cloudflare build (see the alias
 * in next.config.ts). sharp and the face models can't run in a Worker, so the
 * original goes over a private service binding to the blur container
 * (cloudflare/blur), which runs the real engine. Any problem throws, and the
 * pipeline then quarantines the photo: nothing is published unblurred.
 */
export async function processImage(input: Buffer, opts: ProcessOptions = {}): Promise<ProcessResult> {
  const blur = cloudflare()?.env.BLUR;
  if (!blur) throw new Error("The photo blur service is not connected.");
  const res = await blur.fetch(
    new Request("https://blur/process", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "X-Blur-Options": JSON.stringify(opts) },
      body: new Uint8Array(input),
    }),
  );
  if (!res.ok) throw new Error(`Photo blurring failed (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
  const meta = JSON.parse(res.headers.get("X-Blur-Result") ?? "null") as ProcessResult | null;
  if (meta?.outcome === "needs_review") return meta;
  if (meta?.outcome !== "ready") throw new Error("The photo blur service sent an unexpected answer.");
  const jpeg = Buffer.from(await res.arrayBuffer());
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("The photo blur service sent no image.");
  return { ...meta, jpeg };
}
