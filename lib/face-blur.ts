/**
 * Browser-only head blurring for profile photos.
 *
 * Customers are only ever served the blurred copy produced here; originals stay
 * staff-only. Only the head (top of the hair down to the chin) is covered with
 * a heavy, irreversible blur; the neck and body stay visible. Heads are found
 * with two MediaPipe models (loaded lazily, so only admin pages download them):
 * a face detector for close-ups and a pose landmarker, which also finds heads
 * in full-body photos and faces turned away. An admin can also place the blur
 * by hand. When no head is found, or neither model can load, the WHOLE photo
 * is blurred and `needsManual` is set, so a missed detection never exposes a
 * face.
 */
import type { FaceDetector, PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  ellipseFromFaceBox,
  ellipsesFromPose,
  ellipseFromTap,
  groupHeads,
  blurSteps,
  groupRect,
  type Box,
  type HeadEllipse,
  type ManualHead,
} from "./head-region";

// Keep in sync with the @mediapipe/tasks-vision version in package.json.
const MEDIAPIPE_VERSION = "1.2.0";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";

/** Longest side of the generated image, in pixels. */
export const MAX_OUTPUT_PX = 1600;
const JPEG_QUALITY = 0.85;
/**
 * A head is averaged down to at most this many pixels across before being
 * smoothed back up, so no facial features (eyes, nose, mouth, outline) survive.
 */
const HEAD_BLUR_TARGET_PX = 4;

export type BlurResult = {
  blob: Blob;
  /** Number of heads blurred (0 when the whole photo was blurred). */
  heads: number;
  mode: "heads" | "whole";
  /** True when neither head detector could be loaded. */
  detectionFailed: boolean;
  /** True when no head was found automatically; an admin should place the blur by hand. */
  needsManual: boolean;
};

export type { ManualHead };

let filesetPromise: ReturnType<typeof loadFileset> | null = null;
let facePromise: Promise<FaceDetector> | null = null;
let posePromise: Promise<PoseLandmarker> | null = null;

async function loadFileset() {
  const vision = await import("@mediapipe/tasks-vision");
  return { vision, fileset: await vision.FilesetResolver.forVisionTasks(WASM_URL) };
}

/** Loads once and caches; a failure clears the cache so a later call can retry. */
function cached<T>(get: () => Promise<T> | null, set: (p: Promise<T> | null) => void, load: () => Promise<T>): Promise<T> {
  let p = get();
  if (!p) {
    p = load().catch((err) => {
      set(null);
      throw err;
    });
    set(p);
  }
  return p;
}

function getFileset() {
  return cached(() => filesetPromise, (p) => (filesetPromise = p), loadFileset);
}

/** Tries the GPU first and falls back to the CPU. */
async function withDelegate<T>(create: (delegate: "GPU" | "CPU") => Promise<T>) {
  try {
    return await create("GPU");
  } catch {
    return await create("CPU");
  }
}

function getFaceDetector() {
  return cached(() => facePromise, (p) => (facePromise = p), async () => {
    const { vision, fileset } = await getFileset();
    return withDelegate((delegate) =>
      vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.4,
      }),
    );
  });
}

function getPoseLandmarker() {
  return cached(() => posePromise, (p) => (posePromise = p), async () => {
    const { vision, fileset } = await getFileset();
    return withDelegate((delegate) =>
      vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
        runningMode: "IMAGE",
        numPoses: 6,
        minPoseDetectionConfidence: 0.4,
        minPosePresenceConfidence: 0.4,
      }),
    );
  });
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function context(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("This browser can't process images.");
  return ctx;
}

/** Decodes the image (respecting EXIF rotation) onto a canvas no larger than MAX_OUTPUT_PX. */
async function decode(input: Blob) {
  const bitmap = await createImageBitmap(input, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_OUTPUT_PX / Math.max(bitmap.width, bitmap.height));
  const c = canvas(bitmap.width * scale, bitmap.height * scale);
  context(c).drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  return c;
}

function iou(a: Box, b: Box) {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

/**
 * Runs the face detector on the whole image and on overlapping tiles. The
 * tiles help with small faces, which the short-range model can miss when the
 * image is shrunk to its input size. The same face found again in a tile is
 * dropped (the whole-image box wins), so duplicates don't widen the blur.
 */
function findFaces(detector: FaceDetector, src: HTMLCanvasElement): HeadEllipse[] {
  const boxes: Box[] = [];
  const add = (b: Box) => {
    if (b.w >= 4 && b.h >= 4 && !boxes.some((o) => iou(o, b) > 0.3)) boxes.push(b);
  };
  const detectIn = (sx: number, sy: number, sw: number, sh: number) => {
    const tile = sx === 0 && sy === 0 && sw === src.width && sh === src.height ? src : canvas(sw, sh);
    if (tile !== src) context(tile).drawImage(src, sx, sy, sw, sh, 0, 0, tile.width, tile.height);
    for (const d of detector.detect(tile).detections) {
      const bb = d.boundingBox;
      if (bb) add({ x: sx + bb.originX, y: sy + bb.originY, w: bb.width, h: bb.height });
    }
  };

  detectIn(0, 0, src.width, src.height);
  const tw = src.width * 0.6;
  const th = src.height * 0.6;
  for (const fx of [0, 0.4]) for (const fy of [0, 0.4]) detectIn(src.width * fx, src.height * fy, tw, th);
  return boxes.map(ellipseFromFaceBox);
}

/** Finds each person's head from body landmarks; works for full-body shots and turned heads. */
function findPoseHeads(landmarker: PoseLandmarker, src: HTMLCanvasElement): HeadEllipse[] {
  const out: HeadEllipse[] = [];
  for (const person of landmarker.detect(src).landmarks) {
    out.push(...ellipsesFromPose(person.map((l) => ({ x: l.x * src.width, y: l.y * src.height, visibility: l.visibility }))));
  }
  return out;
}

/** Draws `img` scaled onto a new canvas of w×h with smoothing. */
function resample(img: HTMLCanvasElement, w: number, h: number) {
  const c = canvas(w, h);
  const cctx = context(c);
  cctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingQuality = "high";
  cctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/**
 * Covers `rect` of `ctx` with a heavy, smooth blur of `src`, clipped by `clip`.
 * The area is halved step by step until its longer side is `target` px, then
 * doubled back up, which averages it into a soft smudge with no recoverable
 * features and no visible blocks (and needs no `ctx.filter`).
 */
function smear(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, rect: Box, target: number, clip?: () => void) {
  const full = canvas(rect.w, rect.h);
  context(full).drawImage(src, rect.x, rect.y, rect.w, rect.h, 0, 0, full.width, full.height);
  const steps = blurSteps(full.width, full.height, target);
  let small = full;
  for (const s of steps) small = resample(small, s.w, s.h);
  for (const s of steps.slice(0, -1).reverse()) small = resample(small, s.w, s.h);
  ctx.save();
  if (clip) {
    ctx.beginPath();
    clip();
    ctx.clip();
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, small.width, small.height, rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

function toJpeg(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode the image."))), "image/jpeg", JPEG_QUALITY),
  );
}

/** Runs both detectors; each one that fails to load is skipped. */
async function detectHeads(src: HTMLCanvasElement): Promise<{ heads: HeadEllipse[]; failed: boolean }> {
  const [face, pose] = await Promise.allSettled([getFaceDetector(), getPoseLandmarker()]);
  const heads: HeadEllipse[] = [];
  let ran = 0;
  if (face.status === "fulfilled") {
    try {
      heads.push(...findFaces(face.value, src));
      ran++;
    } catch (err) {
      console.error("Face detection failed", err);
    }
  } else console.error("Face detector unavailable", face.reason);
  if (pose.status === "fulfilled") {
    try {
      heads.push(...findPoseHeads(pose.value, src));
      ran++;
    } catch (err) {
      console.error("Pose detection failed", err);
    }
  } else console.error("Pose landmarker unavailable", pose.reason);
  return { heads, failed: ran === 0 };
}

/**
 * Returns a JPEG copy of the image with every head blurred from the hair down
 * to the chin. `heads` places the blur by hand instead of detecting; `whole`
 * blurs everything. With neither, heads are detected automatically and the
 * whole photo is blurred if none is found.
 */
export async function blurFaces(input: Blob, opts: { whole?: boolean; heads?: ManualHead[] } = {}): Promise<BlurResult> {
  const src = await decode(input);
  const out = canvas(src.width, src.height);
  const ctx = context(out);
  ctx.drawImage(src, 0, 0);

  let heads: HeadEllipse[] = [];
  let detectionFailed = false;
  if (opts.heads?.length) {
    heads = opts.heads.map((h) => ellipseFromTap(h, src.width, src.height));
  } else if (!opts.whole) {
    ({ heads, failed: detectionFailed } = await detectHeads(src));
  }

  // Each group is one head seen by one or more detectors; blur the union of
  // its ellipses in one pass so the blur has no seams.
  let blurred = 0;
  for (const group of groupHeads(heads)) {
    const rect = groupRect(group, src.width, src.height);
    if (!rect) continue;
    smear(ctx, src, rect, HEAD_BLUR_TARGET_PX, () => {
      for (const e of group) {
        ctx.moveTo(e.cx + e.rx, e.cy);
        ctx.ellipse(e.cx, e.cy, e.rx, e.ry, 0, 0, Math.PI * 2);
      }
    });
    blurred++;
  }

  if (blurred === 0) {
    smear(ctx, src, { x: 0, y: 0, w: src.width, h: src.height }, Math.max(src.width, src.height) / 40);
    return { blob: await toJpeg(out), heads: 0, mode: "whole", detectionFailed, needsManual: !opts.whole };
  }
  return { blob: await toJpeg(out), heads: blurred, mode: "heads", detectionFailed: false, needsManual: false };
}

/** Downloads an image (e.g. an original photo from Convex storage) and blurs it. */
export async function fetchAndBlur(url: string, opts: { whole?: boolean; heads?: ManualHead[] } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download the photo (HTTP ${res.status}).`);
  return await blurFaces(await res.blob(), opts);
}

/** Short label describing what was blurred, for admin previews. */
export function blurLabel(r: Pick<BlurResult, "heads" | "mode" | "detectionFailed" | "needsManual">) {
  if (r.mode === "heads") return `${r.heads} head${r.heads === 1 ? "" : "s"} blurred`;
  if (r.detectionFailed) return "Head detection unavailable – tap the head to place the blur";
  if (r.needsManual) return "No head found – tap the head to place the blur";
  return "Whole photo blurred";
}
