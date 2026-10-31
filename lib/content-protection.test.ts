import { describe, expect, test } from "vitest";
import { blockedShortcut, isProtectedTarget } from "./content-protection";

const k = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe("blockedShortcut", () => {
  test("blocks save, print and screenshot shortcuts", () => {
    expect(blockedShortcut(k("s", { ctrlKey: true }))).toBe("save");
    expect(blockedShortcut(k("S", { metaKey: true }))).toBe("save");
    expect(blockedShortcut(k("p", { ctrlKey: true }))).toBe("print");
    expect(blockedShortcut(k("PrintScreen"))).toBe("screenshot");
    expect(blockedShortcut(k("4", { metaKey: true, shiftKey: true }))).toBe("screenshot");
    expect(blockedShortcut(k("S", { metaKey: true, shiftKey: true }))).toBe("screenshot");
    expect(blockedShortcut(k("u", { ctrlKey: true }))).toBe("view-source");
    expect(blockedShortcut(k("F12"))).toBe("devtools");
    expect(blockedShortcut(k("I", { ctrlKey: true, shiftKey: true }))).toBe("devtools");
  });

  test("lets ordinary typing and editing shortcuts through", () => {
    expect(blockedShortcut(k("s"))).toBeNull();
    expect(blockedShortcut(k("4", { shiftKey: true }))).toBeNull();
    expect(blockedShortcut(k("c", { ctrlKey: true }))).toBeNull();
    expect(blockedShortcut(k("v", { metaKey: true }))).toBeNull();
    expect(blockedShortcut(k("Enter"))).toBeNull();
  });
});

describe("isProtectedTarget", () => {
  test("handles non-elements safely", () => {
    expect(isProtectedTarget(null)).toBe(false);
    expect(isProtectedTarget({} as EventTarget)).toBe(false);
  });

  test("matches images and anything inside a protected container", () => {
    const img = { tagName: "IMG", closest: () => null } as unknown as EventTarget;
    const inside = { tagName: "DIV", closest: (s: string) => (s === "[data-protected]" ? {} : null) } as unknown as EventTarget;
    const plain = { tagName: "P", closest: () => null } as unknown as EventTarget;
    expect(isProtectedTarget(img)).toBe(true);
    expect(isProtectedTarget(inside)).toBe(true);
    expect(isProtectedTarget(plain)).toBe(false);
  });
});
