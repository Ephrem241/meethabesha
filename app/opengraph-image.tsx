import { ImageResponse } from "next/og";
import { BrandMark } from "@/lib/brand-image";
import { siteConfig } from "@/lib/site";

export const alt = `${siteConfig.name} — ${siteConfig.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 80,
        color: "#fff8f7",
        backgroundColor: "#17121d",
        backgroundImage: "radial-gradient(ellipse 80% 70% at 75% 0%, rgba(200,45,105,0.35), transparent 60%)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <BrandMark size={84} />
        <div style={{ fontSize: 44, fontWeight: 600 }}>{siteConfig.name}</div>
      </div>
      <div style={{ marginTop: 40, fontSize: 76, lineHeight: 1.05, fontWeight: 600, color: "#e8b76a" }}>{siteConfig.tagline}</div>
      <div style={{ marginTop: 28, fontSize: 30, color: "#a9a0ae", maxWidth: 900 }}>Verified, consent-first profiles · 21+</div>
    </div>,
    size,
  );
}
