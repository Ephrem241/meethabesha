import { ImageResponse } from "next/og";
import { BrandMark } from "@/lib/brand-image";

/**
 * PNG app icons for the web app manifest (Android home screen and splash).
 * "maskable" keeps the mark inside the 80% safe zone so launchers can crop
 * it into any shape.
 */
const ICONS = {
  "icon-192.png": { size: 192, mark: 150, maskable: false },
  "icon-512.png": { size: 512, mark: 400, maskable: false },
  "maskable-512.png": { size: 512, mark: 300, maskable: true },
  "badge-96.png": { size: 96, mark: 80, maskable: false },
} as const;

type Name = keyof typeof ICONS;

export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.keys(ICONS).map((name) => ({ name }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const spec = ICONS[name as Name];
  if (!spec) return new Response("Not found", { status: 404 });
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: spec.maskable ? "radial-gradient(circle at 50% 40%, #2a1a2f 0%, #0d0a11 70%)" : "#0d0a11",
          borderRadius: spec.maskable ? 0 : spec.size * 0.22,
        }}
      >
        <BrandMark size={spec.mark} />
      </div>
    ),
    { width: spec.size, height: spec.size, headers: { "Cache-Control": "public, max-age=86400, immutable" } },
  );
}
