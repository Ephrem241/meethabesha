import { describe, expect, test } from "vitest";
import { isProtectedImageUrl } from "./profile-image";

const SITE = "https://www.meethabesha.com";
const ORIGINS = [SITE];

describe("profile image URL guard", () => {
  test("allows only this site's signed /api/h/img URLs (and local upload previews)", () => {
    expect(isProtectedImageUrl(`${SITE}/api/h/img?t=abc.def`, ORIGINS)).toBe(true);
    expect(isProtectedImageUrl("blob:https://site/123", ORIGINS)).toBe(true);
  });

  test("refuses raw storage URLs, other hosts, other paths and unsigned URLs", () => {
    for (const bad of [
      "https://acct.r2.cloudflarestorage.com/photos/abc",
      "https://evil.example.com/api/h/img?t=abc",
      `${SITE}/api/h/inquiry-attachment?t=abc`,
      `${SITE}/img?t=abc`,
      `${SITE}/api/h/img`,
      `${SITE}/api/h/img?t=`,
      "/_next/image?url=x",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "",
      null,
      undefined,
    ]) {
      expect(isProtectedImageUrl(bad, ORIGINS)).toBe(false);
    }
  });
});
