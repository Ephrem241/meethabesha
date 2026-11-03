import { describe, expect, test } from "vitest";
import { blurSteps, ellipseFromFaceBox, ellipsesFromPose, ellipseFromTap, ellipseRect, groupHeads, groupRect, type HeadEllipse, type Point } from "./head-region";

describe("blurSteps", () => {
  test("halves each step until the longer side is at most the target", () => {
    const steps = blurSteps(300, 375, 4);
    expect(steps[0]).toEqual({ w: 150, h: 188 });
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].w).toBe(Math.ceil(steps[i - 1].w / 2));
      expect(steps[i].h).toBe(Math.ceil(steps[i - 1].h / 2));
    }
    const last = steps.at(-1)!;
    expect(Math.max(last.w, last.h)).toBeLessThanOrEqual(4);
    expect(Math.max(steps.at(-2)!.w, steps.at(-2)!.h)).toBeGreaterThan(4);
  });

  test("never goes below 1 px, even for thin areas or a zero target", () => {
    for (const s of blurSteps(1000, 3, 0)) {
      expect(s.w).toBeGreaterThanOrEqual(1);
      expect(s.h).toBeGreaterThanOrEqual(1);
    }
    expect(blurSteps(1000, 3, 0).at(-1)).toEqual({ w: 1, h: 1 });
  });

  test("does nothing when the area is already small enough", () => {
    expect(blurSteps(4, 3, 4)).toEqual([]);
  });
});

const bottom = (e: HeadEllipse) => e.cy + e.ry;
const top = (e: HeadEllipse) => e.cy - e.ry;
/** Bounds of the union of a head's ellipses. */
const bounds = (es: HeadEllipse[]) => ({
  top: Math.min(...es.map(top)),
  bottom: Math.max(...es.map(bottom)),
  left: Math.min(...es.map((e) => e.cx - e.rx)),
  right: Math.max(...es.map((e) => e.cx + e.rx)),
});
const covers = (es: HeadEllipse[], x: number, y: number) => es.some((e) => ((x - e.cx) / e.rx) ** 2 + ((y - e.cy) / e.ry) ** 2 <= 1);

/**
 * A front-facing person in a 1000×1500 full-body photo, in pixels. The head is
 * ~100px wide: eyes at y=200, mouth at y=240, chin ~265, shoulders at y=330.
 */
function frontalPose(): Point[] {
  const lm: Point[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  const set = (i: number, x: number, y: number, visibility = 0.99) => (lm[i] = { x, y, visibility });
  set(0, 500, 222); // nose
  set(1, 485, 200); set(2, 478, 200); set(3, 470, 200); // left eye inner/centre/outer
  set(4, 515, 200); set(5, 522, 200); set(6, 530, 200); // right eye
  set(7, 460, 210); set(8, 540, 210); // ears
  set(9, 488, 240); set(10, 512, 240); // mouth
  set(11, 410, 330); set(12, 590, 330); // shoulders
  return lm;
}

/** A head in profile facing left on a front-facing torso (arms out), like a yoga pose. */
function profilePose(): Point[] {
  const lm: Point[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0.05 }));
  lm[0] = { x: 400, y: 220, visibility: 0.95 }; // nose tip
  lm[2] = { x: 418, y: 200, visibility: 0.9 }; // near eye
  lm[5] = { x: 420, y: 201, visibility: 0.6 }; // far eye, hidden behind the nose
  lm[7] = { x: 466, y: 210, visibility: 0.9 }; // near ear
  lm[8] = { x: 470, y: 211, visibility: 0.6 }; // far ear, almost the same spot
  lm[9] = { x: 410, y: 240, visibility: 0.9 }; lm[10] = { x: 412, y: 240, visibility: 0.7 }; // mouth
  lm[11] = { x: 360, y: 300, visibility: 0.99 }; lm[12] = { x: 560, y: 300, visibility: 0.99 }; // shoulders
  return lm;
}

describe("ellipseFromFaceBox", () => {
  test("covers hair above the box and stops at the chin", () => {
    const e = ellipseFromFaceBox({ x: 100, y: 100, w: 80, h: 80 });
    expect(top(e)).toBeCloseTo(60);
    expect(bottom(e)).toBeCloseTo(180); // box bottom ≈ chin
    expect(e.cx).toBe(140);
    expect(e.rx).toBeGreaterThan(40);
  });
});

describe("ellipsesFromPose", () => {
  test("blurs from above the eyes to the chin, keeping the neck and shoulders visible", () => {
    const b = bounds(ellipsesFromPose(frontalPose()));
    expect(b.top).toBeLessThan(200 - 60); // well above the eyes (hair)
    expect(b.bottom).toBeGreaterThan(240); // below the mouth
    expect(b.bottom).toBeLessThan(330 - 30); // clearly above the shoulders
    expect(b.left).toBeLessThan(460); // ears covered
    expect(b.right).toBeGreaterThan(540);
  });

  test("never reaches into the shoulders even when the head is bowed", () => {
    const lm = frontalPose();
    const upright = bounds(ellipsesFromPose(lm)).bottom;
    lm[11] = { ...lm[11], y: 280 };
    lm[12] = { ...lm[12], y: 280 };
    const b = bounds(ellipsesFromPose(lm));
    expect(b.bottom).toBeLessThan(upright);
    expect(b.bottom).toBeLessThan(280);
    expect(b.bottom).toBeGreaterThan(240); // still covers the mouth
  });

  test("covers the face even if that means touching the shoulders", () => {
    const lm = frontalPose();
    lm[11] = { ...lm[11], y: 235 };
    lm[12] = { ...lm[12], y: 235 };
    expect(bounds(ellipsesFromPose(lm)).bottom).toBeGreaterThan(240);
  });

  test("covers the nose, mouth, chin and back of a head in profile", () => {
    const es = ellipsesFromPose(profilePose());
    expect(covers(es, 398, 220)).toBe(true); // nose tip
    expect(covers(es, 408, 242)).toBe(true); // lips
    expect(covers(es, 414, 255)).toBe(true); // chin
    expect(covers(es, 505, 190)).toBe(true); // back of the head
    expect(covers(es, 465, 285)).toBe(false); // neck stays visible
  });

  test("handles a profile view with only one ear and the nose", () => {
    const lm: Point[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0.05 }));
    lm[0] = { x: 400, y: 220, visibility: 0.9 }; // nose (facing left)
    lm[2] = { x: 415, y: 200, visibility: 0.8 }; // one eye
    lm[8] = { x: 470, y: 210, visibility: 0.9 }; // one ear
    lm[10] = { x: 410, y: 240, visibility: 0.8 }; // mouth corner
    const b = bounds(ellipsesFromPose(lm));
    expect(b.left).toBeLessThanOrEqual(400); // nose covered
    expect(b.right).toBeGreaterThan(500); // back of the head covered
  });

  test("real landmarks from a full-body yoga photo with the head in profile (1000×667)", () => {
    // MediaPipe pose output; the real head spans x≈452–502, crown y≈242, chin y≈310, shoulders y≈320.
    const xy: [number, number][] = [[462, 288], [467, 279], [470, 278], [474, 277], [463, 279], [462, 279], [462, 279], [492, 278], [473, 279], [471, 296], [463, 297], [544, 320], [451, 325]];
    const es = ellipsesFromPose(xy.map(([x, y]) => ({ x, y, visibility: 1 })));
    expect(covers(es, 455, 288)).toBe(true); // nose tip
    expect(covers(es, 466, 309)).toBe(true); // chin
    expect(covers(es, 498, 262)).toBe(true); // back of the head
    expect(covers(es, 486, 318)).toBe(false); // neck stays visible
  });

  test("returns nothing when the head isn't visible", () => {
    const lm = frontalPose().map((p, i) => (i <= 10 ? { ...p, visibility: 0.1 } : p));
    expect(ellipsesFromPose(lm)).toEqual([]);
  });
});

describe("ellipseFromTap", () => {
  test("scales fractions to pixels and makes the head taller than wide", () => {
    expect(ellipseFromTap({ x: 0.5, y: 0.25, size: 0.1 }, 1000, 2000)).toEqual({ cx: 500, cy: 500, rx: 100, ry: 125 });
  });
});

describe("ellipseRect", () => {
  test("clips to the image edges", () => {
    expect(ellipseRect({ cx: 10, cy: 10, rx: 50, ry: 50 }, 200, 100)).toEqual({ x: 0, y: 0, w: 60, h: 60 });
    expect(ellipseRect({ cx: 190, cy: 90, rx: 50, ry: 50 }, 200, 100)).toEqual({ x: 140, y: 40, w: 60, h: 60 });
  });

  test("returns null for an ellipse outside the image", () => {
    expect(ellipseRect({ cx: -100, cy: 50, rx: 20, ry: 20 }, 200, 100)).toBeNull();
  });
});

describe("groupHeads", () => {
  test("groups two detections of the same head so both areas are blurred", () => {
    const face = { cx: 480, cy: 200, rx: 40, ry: 50 }; // tight box on a sideways face
    const pose = { cx: 520, cy: 195, rx: 70, ry: 90 }; // also covers the back of the head
    expect(groupHeads([face, pose])).toEqual([[face, pose]]);
  });

  test("keeps separate people apart", () => {
    const a = { cx: 200, cy: 200, rx: 50, ry: 60 };
    const b = { cx: 600, cy: 210, rx: 50, ry: 60 };
    expect(groupHeads([a, b])).toEqual([[a], [b]]);
  });

  test("joins groups bridged by a later detection", () => {
    const a = { cx: 100, cy: 100, rx: 30, ry: 30 };
    const b = { cx: 190, cy: 100, rx: 30, ry: 30 };
    const bridge = { cx: 145, cy: 100, rx: 55, ry: 30 }; // contains both centres
    expect(groupHeads([a, b, bridge])).toHaveLength(1);
  });

  test("groupRect bounds the whole group within the image", () => {
    expect(groupRect([{ cx: 50, cy: 50, rx: 20, ry: 20 }, { cx: 90, cy: 40, rx: 20, ry: 30 }], 100, 100)).toEqual({ x: 30, y: 10, w: 70, h: 60 });
  });
});
