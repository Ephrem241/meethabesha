/**
 * Browser-only face blurring for profile photos.
 *
 * Customers are only ever served the blurred copy produced here; originals stay
 * staff-only. Faces are found with MediaPipe's face detector (loaded lazily, so
 * only admin pages download it) and covered with a heavy, irreversible blur.
 * When no face is found, or the detector can't load, the WHOLE photo is
 * blurred instead, so a missed detection never exposes a face.
 */
import type { FaceDetector } from "@mediapipe/tasks-vision";

// Keep in sync with the @mediapipe/tasks-vision version in package.json.
const MEDIAPIPE_VERSION = "1.2.0";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

/** Longest side of the generated image, in pixels. */
export const MAX_OUTPUT_PX = 1600;
const JPEG_QUALITY = 0.85;

export type BlurResult = {
  blob: Blob;
  /** Number of faces found and blurred (0 when the whole photo was blurred). */
  faces: number;
  mode: "faces" | "whole";
  /** True when the face detector couldn't be loaded and the whole photo was blurred as a fallback. */
  detectionFailed: boolean;
};

type Box = { x: number; y: number; w: number; h: number };

let detectorPromise: Promise<FaceDetector> | null = null;

function getDetector(): Promise<FaceDetector> {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
      const create = (delegate: "GPU" | "CPU") =>
        FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: "IMAGE",
          minDetectionConfidence: 0.4,
        });
      try {
        return await create("GPU");
      } catch {
        return await create("CPU");
      }
    })().catch((err) => {
      detectorPromise = null; // allow a retry later
      throw err;
    });
  }
  return detectorPromise;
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
 * Runs the detector on the whole image and on overlapping tiles. The tiles
 * help with small faces (full-body photos), which the short-range model can
 * miss when the image is shrunk to its input size.
 */
function findFaces(detector: FaceDetector, src: HTMLCanvasElement): Box[] {
  const boxes: Box[] = [];
  const add = (b: Box) => {
    if (b.w < 4 || b.h < 4) return;
    if (!boxes.some((o) => iou(o, b) > 0.3)) boxes.push(b);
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
  return boxes;
}

/** Covers `rect` of `ctx` with a heavily downsampled copy of `src`, clipped by `clip`. */
function smear(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, rect: Box, factor: number, clip?: () => void) {
  const small = canvas(Math.max(3, rect.w / factor), Math.max(3, rect.h / factor));
  const sctx = context(small);
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(src, rect.x, rect.y, rect.w, rect.h, 0, 0, small.width, small.height);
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

/**
 * Returns a JPEG copy of the image with every detected face blurred, or the
 * whole image blurred when `whole` is set or no face is found.
 */
export async function blurFaces(input: Blob, opts: { whole?: boolean } = {}): Promise<BlurResult> {
  const src = await decode(input);
  const out = canvas(src.width, src.height);
  const ctx = context(out);
  ctx.drawImage(src, 0, 0);

  let boxes: Box[] = [];
  let detectionFailed = false;
  if (!opts.whole) {
    try {
      boxes = findFaces(await getDetector(), src);
    } catch (err) {
      console.error("Face detection unavailable; blurring the whole photo", err);
      detectionFailed = true;
    }
  }

  if (boxes.length === 0) {
    smear(ctx, src, { x: 0, y: 0, w: src.width, h: src.height }, 40);
    return { blob: await toJpeg(out), faces: 0, mode: "whole", detectionFailed };
  }

  for (const b of boxes) {
    // Generous ellipse: wider than the detector box and extended upwards to cover hair and ears.
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h * 0.42;
    const rx = b.w * 0.85;
    const ry = b.h * 1.05;
    const rect = {
      x: Math.max(0, cx - rx),
      y: Math.max(0, cy - ry),
      w: Math.min(src.width, cx + rx) - Math.max(0, cx - rx),
      h: Math.min(src.height, cy + ry) - Math.max(0, cy - ry),
    };
    smear(ctx, src, rect, Math.max(12, b.w / 6), () => ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2));
  }
  return { blob: await toJpeg(out), faces: boxes.length, mode: "faces", detectionFailed };
}

/** Downloads an image (e.g. an original photo from Convex storage) and blurs it. */
export async function fetchAndBlur(url: string, opts: { whole?: boolean } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download the photo (HTTP ${res.status}).`);
  return await blurFaces(await res.blob(), opts);
}

/** Short label describing what was blurred, for admin previews. */
export function blurLabel(r: Pick<BlurResult, "faces" | "mode" | "detectionFailed">) {
  if (r.mode === "faces") return `${r.faces} face${r.faces === 1 ? "" : "s"} blurred`;
  if (r.detectionFailed) return "Face detection unavailable – whole photo blurred";
  return "No face found – whole photo blurred";
}
