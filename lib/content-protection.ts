/**
 * Client-side deterrents against saving, sharing and screenshotting profile photos.
 *
 * A browser can never fully stop a determined visitor (OS screenshot tools, a second camera,
 * devtools), so these rules aim to remove every easy path: right-click "Save image", drag-to-desktop,
 * long-press "Save/Share image" on phones, Ctrl/Cmd+S, printing, and the Web Share API.
 */

export type ShortcutEvent = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

export type BlockedShortcut = "save" | "print" | "screenshot" | "devtools" | "view-source";

/** Classifies a key press as a shortcut we block, or null when it should pass through untouched. */
export function blockedShortcut(e: ShortcutEvent): BlockedShortcut | null {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const mod = e.ctrlKey || e.metaKey;

  if (key === "PrintScreen") return "screenshot";
  // macOS screenshot chords (Cmd+Shift+3/4/5/6). The OS usually captures them first, but when the
  // browser does see them we still hide the photos.
  if (e.metaKey && e.shiftKey && ["3", "4", "5", "6", "#", "$", "%", "^"].includes(key)) return "screenshot";
  // Windows Snipping Tool (Win+Shift+S) reaches the page as Meta+Shift+S in some browsers.
  if (e.metaKey && e.shiftKey && key === "s") return "screenshot";
  if (mod && !e.shiftKey && key === "s") return "save";
  if (mod && key === "p") return "print";
  if (mod && !e.shiftKey && key === "u") return "view-source";
  if (key === "F12") return "devtools";
  if (mod && (e.shiftKey || e.altKey) && ["i", "j", "c"].includes(key)) return "devtools";
  return null;
}

/** True when an event target is (or sits inside) a protected photo. */
export function isProtectedTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  const el = target as Element;
  return el.tagName === "IMG" || el.closest("[data-protected]") !== null;
}
