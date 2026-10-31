"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { blockedShortcut, isProtectedTarget } from "@/lib/content-protection";

/**
 * Site-wide guard for profile photos: no right-click/long-press saving, no dragging images out,
 * no save/print shortcuts, no Web Share, and photos are blurred whenever the page is hidden,
 * loses focus, is printed or a screenshot key is pressed.
 */
export function ContentProtection() {
  useEffect(() => {
    const root = document.documentElement;
    let shieldTimer: ReturnType<typeof setTimeout> | undefined;

    const shield = (ms?: number) => {
      root.dataset.shield = "on";
      clearTimeout(shieldTimer);
      if (ms) shieldTimer = setTimeout(unshield, ms);
    };
    const unshield = () => {
      clearTimeout(shieldTimer);
      delete root.dataset.shield;
    };

    const onContextMenu = (e: MouseEvent) => {
      if (isProtectedTarget(e.target)) e.preventDefault();
    };
    const onDragStart = (e: DragEvent) => {
      if (isProtectedTarget(e.target)) e.preventDefault();
    };
    const onCopy = (e: ClipboardEvent) => {
      const sel = document.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const fragment = sel.getRangeAt(0).cloneContents();
      if (fragment.querySelector("img, [data-protected]")) {
        e.preventDefault();
        toast.error("Photos can't be copied.");
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const kind = blockedShortcut(e);
      if (!kind) return;
      e.preventDefault();
      if (kind === "screenshot") {
        shield(3000);
        // Overwrite whatever the screenshot put on the clipboard (best effort, needs focus).
        navigator.clipboard?.writeText("").catch(() => {});
        toast.error("Screenshots of profiles aren't allowed.");
      } else if (kind === "save" || kind === "print") {
        toast.error("Saving or printing profiles isn't allowed.");
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      // Windows fires PrintScreen only on keyup.
      if (e.key === "PrintScreen") {
        shield(3000);
        navigator.clipboard?.writeText("").catch(() => {});
        toast.error("Screenshots of profiles aren't allowed.");
      }
    };
    const onVisibility = () => (document.hidden ? shield() : unshield());
    const onBlur = () => shield();
    const onFocus = () => unshield();
    const onBeforePrint = () => shield();
    const onAfterPrint = () => unshield();

    // Disable the Web Share API so nothing on the site can hand photos to other apps.
    try {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "canShare", { value: () => false, configurable: true });
    } catch {
      /* non-configurable in some browsers; the Permissions-Policy header covers them */
    }

    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("dragstart", onDragStart);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("beforeprint", onBeforePrint);
    window.addEventListener("afterprint", onAfterPrint);
    return () => {
      unshield();
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("dragstart", onDragStart);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("beforeprint", onBeforePrint);
      window.removeEventListener("afterprint", onAfterPrint);
    };
  }, []);

  return null;
}
