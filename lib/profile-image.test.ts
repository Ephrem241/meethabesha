import { describe, expect, test } from "vitest";
import { convexSiteOrigin, isProtectedImageUrl } from "./profile-image";

const SITE = "https://wry-stingray-595.convex.site";

describe("profile image URL guard", () => {
  test("derives the HTTP actions origin from the Convex client URL", () => {
    expect(convexSiteOrigin("https://wry-stingray-595.convex.cloud")).toBe(SITE);
    expect(convexSiteOrigin("http://127.0.0.1:3210")).toBe("http://127.0.0.1:3211");
  });

  test("allows only this deployment's signed /img URLs (and local upload previews)", () => {
    expect(isProtectedImageUrl(`${SITE}/img?t=abc.def`, SITE)).toBe(true);
    expect(isProtectedImageUrl("blob:https://site/123", SITE)).toBe(true);
  });

  test("refuses raw storage URLs, other hosts, other paths and unsigned URLs", () => {
    for (const bad of [
      "https://wry-stingray-595.convex.cloud/api/storage/abc",
      "https://evil-123.convex.site/img?t=abc",
      `${SITE}/inquiry-attachment?t=abc`,
      `${SITE}/img`,
      `${SITE}/img?t=`,
      "/_next/image?url=x",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "",
      null,
      undefined,
    ]) {
      expect(isProtectedImageUrl(bad, SITE)).toBe(false);
    }
  });
});
