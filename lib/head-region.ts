/**
 * Pure geometry for head-only blurring: turns detector output (face boxes,
 * pose landmarks) or an admin's taps into ellipses that cover the head from
 * the top of the hair down to the chin, leaving the neck and body visible.
 * Kept free of DOM/MediaPipe imports so it can be unit-tested.
 */

/** An axis-aligned ellipse in image pixels. */
export type HeadEllipse = { cx: number; cy: number; rx: number; ry: number };

/** An axis-aligned box in image pixels. */
export type Box = { x: number; y: number; w: number; h: number };

/** A landmark in image pixels with the model's visibility score (0–1). */
export type Point = { x: number; y: number; visibility?: number };

/**
 * A head placed by hand in the admin, in fractions of the image so it is
 * independent of display and output size: `x`/`y` is the centre, `size` the
 * horizontal radius, all relative to the image width/height (size: width).
 */
export type ManualHead = { x: number; y: number; size: number };

/** Heads are taller than wide; vertical radius = horizontal radius × this. */
const HEAD_ASPECT = 1.25;

/**
 * From a face-detector box (roughly forehead to chin, cheek to cheek): extend
 * up to cover hair, stop just below the chin, and widen to cover ears and hair.
 */
export function ellipseFromFaceBox(b: Box): HeadEllipse {
  const top = b.y - b.h * 0.5;
  const bottom = b.y + b.h;
  return { cx: b.x + b.w / 2, cy: (top + bottom) / 2, rx: b.w * 0.8, ry: (bottom - top) / 2 };
}

// MediaPipe pose landmark indices.
const NOSE = 0;
const EYES = [1, 2, 3, 4, 5, 6];
const EYE_OUTER_L = 3;
const EYE_OUTER_R = 6;
const EAR_L = 7;
const EAR_R = 8;
const MOUTH = [9, 10];
const SHOULDER_L = 11;
const SHOULDER_R = 12;
const HEAD = [NOSE, ...EYES, EAR_L, EAR_R, ...MOUTH];

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (ns: number[]) => ns.reduce((s, n) => s + n, 0) / ns.length;

/**
 * From one person's pose landmarks (in pixels). Works for full-body photos
 * and for faces turned sideways or away, where face detectors fail. Returns
 * the ellipses that together cover that head (blur their union), or [] when
 * the head isn't visible enough to place it:
 *  - a head ellipse centred between the ears, covering hair and the back of the head;
 *  - a face ellipse centred on the eyes/nose/mouth, so the face itself is always
 *    covered down to the chin even when the head is turned sideways.
 */
export function ellipsesFromPose(lm: Point[], minVisibility = 0.5): HeadEllipse[] {
  const ok = (i: number) => !!lm[i] && (lm[i].visibility ?? 1) >= minVisibility;
  const head = HEAD.filter(ok).map((i) => lm[i]);
  if (head.length < 2) return [];

  const xs = head.map((p) => p.x);
  const ys = head.map((p) => p.y);
  const ears = [EAR_L, EAR_R].filter(ok);
  const earX = ears.length ? mean(ears.map((i) => lm[i].x)) : undefined;

  // Head width: take the largest estimate so a sideways head (where ear and
  // eye distances shrink) is still fully covered.
  const widths: number[] = [];
  if (ears.length === 2) widths.push(dist(lm[EAR_L], lm[EAR_R]) * 1.3);
  if (ok(EYE_OUTER_L) && ok(EYE_OUTER_R)) widths.push(dist(lm[EYE_OUTER_L], lm[EYE_OUTER_R]) * 2);
  if (ok(SHOULDER_L) && ok(SHOULDER_R)) widths.push(dist(lm[SHOULDER_L], lm[SHOULDER_R]) * 0.42);
  // Turned head: the ears sit near the middle of the head, front to back, so
  // the head is about twice as deep as the ear-to-nose distance.
  if (earX !== undefined && ok(NOSE)) widths.push(Math.abs(earX - lm[NOSE].x) * 1.9);
  widths.push(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1.3);

  const eyes = EYES.filter(ok);
  const eyeY = eyes.length ? mean(eyes.map((i) => lm[i].y)) : ok(NOSE) ? lm[NOSE].y : mean(ys);
  const mouth = MOUTH.filter(ok);
  const mouthY = mouth.length ? mean(mouth.map((i) => lm[i].y)) : undefined;
  // Eye-to-mouth distance stays reliable when the head turns: the head is ~2.4× as wide.
  const eyeToMouth = eyes.length && mouthY !== undefined ? mouthY - eyeY : 0;
  if (eyeToMouth > 0) widths.push(eyeToMouth * 2.4);
  const headW = Math.max(...widths);
  if (!(headW > 2)) return [];

  // Eyes sit about halfway down the head; the chin is ~0.65 head-widths below
  // them, and ~0.75 eye-to-mouth distances below the mouth.
  const top = eyeY - headW * 0.85;
  let chin = eyeY + headW * 0.65;
  if (mouthY !== undefined) chin = Math.max(chin, mouthY + headW * 0.22, mouthY + eyeToMouth * 0.75);
  // Never run into the shoulders, but always cover the face below the eyes.
  if (ok(SHOULDER_L) && ok(SHOULDER_R)) {
    const shoulderY = Math.min(lm[SHOULDER_L].y, lm[SHOULDER_R].y);
    chin = Math.max(eyeY + headW * 0.5, Math.min(chin, shoulderY - headW * 0.1));
  }

  const out: HeadEllipse[] = [{ cx: earX ?? mean(xs), cy: (top + chin) / 2, rx: headW * 0.6, ry: (chin - top) / 2 }];

  const face = [NOSE, ...EYES, ...MOUTH].filter(ok).map((i) => lm[i]);
  if (face.length) {
    const fx = face.map((p) => p.x);
    const faceTop = eyeY - headW * 0.35;
    // A little past the chin: the ellipse narrows at its tip, and the chin must be fully covered.
    const faceBottom = chin + headW * 0.06;
    const halfW = Math.max(headW * 0.4, (Math.max(...fx) - Math.min(...fx)) / 2 + headW * 0.2);
    out.push({ cx: (Math.max(...fx) + Math.min(...fx)) / 2, cy: (faceTop + faceBottom) / 2, rx: halfW, ry: (faceBottom - faceTop) / 2 });
  }
  return out;
}

/** From an admin's tap, scaled to an image of `width` × `height` pixels. */
export function ellipseFromTap(h: ManualHead, width: number, height: number): HeadEllipse {
  const rx = h.size * width;
  return { cx: h.x * width, cy: h.y * height, rx, ry: rx * HEAD_ASPECT };
}

/** Bounding box of `e` clipped to the image, or null when it lies outside. */
export function ellipseRect(e: HeadEllipse, width: number, height: number): Box | null {
  const x1 = Math.max(0, e.cx - e.rx);
  const y1 = Math.max(0, e.cy - e.ry);
  const x2 = Math.min(width, e.cx + e.rx);
  const y2 = Math.min(height, e.cy + e.ry);
  if (x2 - x1 < 1 || y2 - y1 < 1) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/**
 * Image sizes for a heavy, smooth blur that needs no `ctx.filter` (not
 * reliable on iPhone Safari): halve repeatedly from w×h until the longer side
 * is at most `target` px. Halving averages neighbouring pixels, so shrinking
 * this way and growing back produces a soft, featureless smudge. Returns each
 * size in order, ending with the smallest; empty if already small enough.
 */
export function blurSteps(w: number, h: number, target: number): { w: number; h: number }[] {
  const t = Math.max(1, target);
  const steps: { w: number; h: number }[] = [];
  let cw = Math.max(1, Math.round(w));
  let ch = Math.max(1, Math.round(h));
  while (Math.max(cw, ch) > t) {
    cw = Math.max(1, Math.ceil(cw / 2));
    ch = Math.max(1, Math.ceil(ch / 2));
    steps.push({ w: cw, h: ch });
  }
  return steps;
}

function overlaps(a: HeadEllipse, b: HeadEllipse) {
  const inside = (p: HeadEllipse, e: HeadEllipse) => ((p.cx - e.cx) / e.rx) ** 2 + ((p.cy - e.cy) / e.ry) ** 2 <= 1;
  if (inside(a, b) || inside(b, a)) return true;
  const ix = Math.max(0, Math.min(a.cx + a.rx, b.cx + b.rx) - Math.max(a.cx - a.rx, b.cx - b.rx));
  const iy = Math.max(0, Math.min(a.cy + a.ry, b.cy + b.ry) - Math.max(a.cy - a.ry, b.cy - b.ry));
  const inter = ix * iy;
  return inter / (4 * a.rx * a.ry + 4 * b.rx * b.ry - inter || 1) > 0.25;
}

/**
 * Groups overlapping ellipses: each group is one head as seen by one or more
 * detectors (e.g. a tight face box plus a pose estimate that also covers the
 * back of a sideways head). Each group is blurred as the union of its
 * ellipses, so nothing either detector found is left visible.
 */
export function groupHeads(list: HeadEllipse[]): HeadEllipse[][] {
  const groups: HeadEllipse[][] = [];
  for (const e of list) {
    if (!(e.rx > 0 && e.ry > 0)) continue;
    const hits = groups.filter((g) => g.some((o) => overlaps(o, e)));
    const merged = [...hits.flat(), e];
    for (const h of hits) groups.splice(groups.indexOf(h), 1);
    groups.push(merged);
  }
  return groups;
}

/** Bounding box of a group of ellipses clipped to the image, or null when outside. */
export function groupRect(group: HeadEllipse[], width: number, height: number): Box | null {
  const rects = group.map((e) => ellipseRect(e, width, height)).filter((r): r is Box => !!r);
  if (!rects.length) return null;
  const x1 = Math.min(...rects.map((r) => r.x));
  const y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
