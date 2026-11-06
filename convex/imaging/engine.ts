"use node";
/**
 * Server-side face blurring for profile photos (Node runtime only).
 *
 * Every customer-facing photo is a derivative produced here from the private
 * original: heads (top of the hair down to the chin) are found automatically
 * and smeared irreversibly, the rest of the photo is left as it was. Nothing
 * else in the system can produce a published photo.
 *
 * Detection runs two open-source models on the CPU with TensorFlow.js; both
 * are vendored in ./models, so no photo or request ever leaves the backend:
 *  - MediaPipe face detector (full range), on the whole photo and on
 *    overlapping tiles so small faces in group or full-body shots are found;
 *  - MoveNet MultiPose, which places heads from body keypoints, including
 *    heads turned sideways or away from the camera.
 * Their results are merged with the same head geometry the admin tools use
 * (lib/head-region.ts). When no head is found the photo is NOT published:
 * the caller quarantines it for an admin to place the blur by hand.
 */
import { createHash } from "node:crypto";
import * as faceDetection from "@tensorflow-models/face-detection";
import * as poseDetection from "@tensorflow-models/pose-detection";
// A named import (used below), not a bare `import "…"`: bundlers treat this
// package's Node entry as side-effect free and would drop a bare import,
// leaving TensorFlow.js without its CPU backend and kernels.
import { version_cpu } from "@tensorflow/tfjs-backend-cpu";
import * as tf from "@tensorflow/tfjs-core";
import sharp from "sharp";
import type { OverlayOptions } from "sharp";
import {
  blurSteps,
  ellipseFromFaceBox,
  ellipseFromTap,
  ellipsesFromPose,
  groupHeads,
  groupRect,
  type Box,
  type HeadEllipse,
  type ManualHead,
  type Point,
} from "../../lib/head-region";
import * as FACE_MODEL from "./models/faceDetectorFull";
import * as POSE_MODEL from "./models/movenetMultipose";

/** Longest side of a published photo, in pixels. */
export const MAX_OUTPUT_PX = 2048;
const JPEG_QUALITY = 88;
/** A head is averaged down to at most this many pixels across, so no facial features survive. */
const HEAD_BLUR_TARGET_PX = 4;
/** Originals larger than this many pixels are refused (decompression-bomb guard). */
const MAX_INPUT_PIXELS = 60_000_000;
/** Pose keypoints below this confidence are ignored. */
const MIN_KEYPOINT_SCORE = 0.3;

export type ProcessOptions = {
  /** Heads placed by an admin (fractions of the image); detection is skipped. */
  manualHeads?: ManualHead[];
  /** Blur the whole photo (an admin's explicit choice); detection is skipped. */
  whole?: boolean;
};

export type ProcessResult =
  | { outcome: "ready"; jpeg: Buffer; heads: number; mode: "detected" | "manual" | "whole"; width: number; height: number }
  | { outcome: "needs_review"; reason: string };

type Detectors = { face: faceDetection.FaceDetector; pose: poseDetection.PoseDetector };

let detectorsPromise: Promise<Detectors> | null = null;

/** Builds a TF.js model loader from a vendored model module, verifying its weights first. */
function vendoredModel(m: { MODEL_JSON: string; WEIGHTS_BASE64: string; WEIGHTS_SHA256: string; SOURCE: string }): tf.io.IOHandler {
  return {
    load: async () => {
      const weights = Buffer.from(m.WEIGHTS_BASE64, "base64");
      if (createHash("sha256").update(weights).digest("hex") !== m.WEIGHTS_SHA256) {
        throw new Error(`Model weights failed their integrity check (${m.SOURCE}).`);
      }
      const json = JSON.parse(m.MODEL_JSON) as {
        modelTopology: object;
        weightsManifest: { weights: tf.io.WeightsManifestEntry[] }[];
        format?: string;
        generatedBy?: string;
        convertedBy?: string;
        signature?: object;
        userDefinedMetadata?: { [key: string]: object };
        modelInitializer?: object;
      };
      return {
        modelTopology: json.modelTopology,
        weightSpecs: json.weightsManifest.flatMap((g) => g.weights),
        weightData: weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength) as ArrayBuffer,
        format: json.format,
        generatedBy: json.generatedBy,
        convertedBy: json.convertedBy,
        signature: json.signature,
        userDefinedMetadata: json.userDefinedMetadata,
        modelInitializer: json.modelInitializer,
      };
    },
  };
}

/** Loads both detectors once per process; a failure clears the cache so the next call retries. */
function getDetectors(): Promise<Detectors> {
  if (!detectorsPromise) {
    detectorsPromise = (async () => {
      if (!(await tf.setBackend("cpu")) || tf.getBackend() !== "cpu") {
        throw new Error(`TensorFlow.js CPU backend (${version_cpu}) is not available.`);
      }
      await tf.ready();
      const face = await faceDetection.createDetector(faceDetection.SupportedModels.MediaPipeFaceDetector, {
        runtime: "tfjs",
        modelType: "full",
        maxFaces: 50,
        detectorModelUrl: vendoredModel(FACE_MODEL),
      });
      const pose = await poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, {
        modelType: poseDetection.movenet.modelType.MULTIPOSE_LIGHTNING,
        modelUrl: vendoredModel(POSE_MODEL),
        enableTracking: false,
        // 256 found every person in the group-photo test where 512 missed one, and is ~3.5× faster on the CPU.
        multiPoseMaxDimension: 256,
        minPoseScore: 0.2,
      });
      return { face, pose };
    })().catch((err) => {
      detectorsPromise = null;
      throw err;
    });
  }
  return detectorsPromise;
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
 * Face detector on the whole image and on four overlapping 60% tiles. Tiles
 * catch small faces that vanish when the whole photo is shrunk to the model's
 * input size; a face found again in a tile is dropped (first box wins).
 */
async function findFaces(detector: faceDetection.FaceDetector, img: tf.Tensor3D): Promise<HeadEllipse[]> {
  const [h, w] = img.shape;
  const boxes: Box[] = [];
  const add = (b: Box) => {
    if (b.w >= 4 && b.h >= 4 && !boxes.some((o) => iou(o, b) > 0.3)) boxes.push(b);
  };
  const regions: [number, number, number, number][] = [[0, 0, w, h]];
  const tw = Math.round(w * 0.6);
  const th = Math.round(h * 0.6);
  for (const fx of [0, 0.4]) for (const fy of [0, 0.4]) regions.push([Math.round(w * fx), Math.round(h * fy), tw, th]);
  for (const [sx, sy, sw, sh] of regions) {
    const tile = sx === 0 && sy === 0 && sw === w && sh === h ? img : tf.slice(img, [sy, sx, 0], [Math.min(sh, h - sy), Math.min(sw, w - sx), 3]);
    try {
      for (const f of await detector.estimateFaces(tile, { flipHorizontal: false })) {
        add({ x: sx + f.box.xMin, y: sy + f.box.yMin, w: f.box.width, h: f.box.height });
      }
    } finally {
      if (tile !== img) tile.dispose();
    }
  }
  return boxes.map(ellipseFromFaceBox);
}

// MoveNet (COCO) keypoint index -> MediaPipe pose index expected by ellipsesFromPose.
const COCO_TO_MEDIAPIPE: Record<number, number> = { 0: 0, 1: 2, 2: 5, 3: 7, 4: 8, 5: 11, 6: 12 };

/** Heads from body keypoints: works for full-body shots and heads turned away. */
async function findPoseHeads(detector: poseDetection.PoseDetector, img: tf.Tensor3D): Promise<HeadEllipse[]> {
  const out: HeadEllipse[] = [];
  for (const pose of await detector.estimatePoses(img, { flipHorizontal: false })) {
    const lm: Point[] = [];
    pose.keypoints.forEach((k, i) => {
      const j = COCO_TO_MEDIAPIPE[i];
      if (j !== undefined) lm[j] = { x: k.x, y: k.y, visibility: k.score ?? 0 };
    });
    out.push(...ellipsesFromPose(lm, MIN_KEYPOINT_SCORE));
  }
  return out;
}

/** Runs both detectors on an RGB image and returns every head ellipse they found. */
export async function detectHeads(rgb: Buffer, width: number, height: number): Promise<HeadEllipse[]> {
  const { face, pose } = await getDetectors();
  const img = tf.tensor3d(new Uint8Array(rgb.buffer, rgb.byteOffset, rgb.byteLength), [height, width, 3], "int32");
  try {
    return [...(await findFaces(face, img)), ...(await findPoseHeads(pose, img))];
  } finally {
    img.dispose();
  }
}

type Raw = { data: Buffer; width: number; height: number };

const rawInput = (r: Raw) => ({ raw: { width: r.width, height: r.height, channels: 3 as const } });

/**
 * A heavy, irreversible smear of `rect` of the image: shrunk step by step to at
 * most `target` px across (each halving averages neighbours), grown back up,
 * then softened so no blocks remain. Returns raw RGB of rect's size.
 */
async function smear(src: Raw, rect: { left: number; top: number; width: number; height: number }, target: number): Promise<Buffer> {
  let cur = await sharp(src.data, rawInput(src)).extract(rect).raw().toBuffer();
  let cw = rect.width;
  let ch = rect.height;
  const steps = blurSteps(cw, ch, target);
  const sizes = [...steps, ...steps.slice(0, -1).reverse(), { w: rect.width, h: rect.height }];
  for (const s of sizes) {
    cur = await sharp(cur, { raw: { width: cw, height: ch, channels: 3 } }).resize(s.w, s.h, { fit: "fill", kernel: "cubic" }).raw().toBuffer();
    cw = s.w;
    ch = s.h;
  }
  const sigma = Math.max(0.5, Math.min(rect.width, rect.height) / 12);
  return await sharp(cur, { raw: { width: cw, height: ch, channels: 3 } }).blur(sigma).raw().toBuffer();
}

/** Integer pixel rectangle covering `b`, clipped to the image. */
function pixelRect(b: Box, width: number, height: number) {
  const left = Math.max(0, Math.floor(b.x));
  const top = Math.max(0, Math.floor(b.y));
  const right = Math.min(width, Math.ceil(b.x + b.w));
  const bottom = Math.min(height, Math.ceil(b.y + b.h));
  return right - left >= 1 && bottom - top >= 1 ? { left, top, width: right - left, height: bottom - top } : null;
}

/**
 * The blur fades out over this fraction beyond each head ellipse, so its edge
 * looks natural. The ellipse itself is always covered at full strength.
 */
const FEATHER = 0.12;

/** Blurs each group of head ellipses (as the union of its ellipses) and returns the composited raw image. */
async function blurHeads(src: Raw, heads: HeadEllipse[]): Promise<{ data: Buffer; blurred: number }> {
  const layers: OverlayOptions[] = [];
  for (const group of groupHeads(heads)) {
    // Grown ellipses: opaque out to the detected ellipse, then a soft falloff to transparent.
    const grown = group.map((e) => ({ ...e, rx: e.rx * (1 + FEATHER), ry: e.ry * (1 + FEATHER) }));
    const box = groupRect(grown, src.width, src.height);
    const rect = box && pixelRect(box, src.width, src.height);
    if (!rect) continue;
    const smeared = await smear(src, rect, HEAD_BLUR_TARGET_PX);
    const solid = (100 / (1 + FEATHER)).toFixed(2);
    const shapes = grown
      .map((e) => `<ellipse cx="${(e.cx - rect.left).toFixed(2)}" cy="${(e.cy - rect.top).toFixed(2)}" rx="${e.rx.toFixed(2)}" ry="${e.ry.toFixed(2)}" fill="url(#f)"/>`)
      .join("");
    const gradient = `<defs><radialGradient id="f"><stop offset="${solid}%" stop-color="#fff" stop-opacity="1"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`;
    const mask = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${rect.width}" height="${rect.height}">${gradient}${shapes}</svg>`))
      .resize(rect.width, rect.height, { fit: "fill" })
      .extractChannel("alpha")
      .raw()
      .toBuffer();
    const layer = await sharp(smeared, { raw: { width: rect.width, height: rect.height, channels: 3 } })
      .joinChannel(mask, { raw: { width: rect.width, height: rect.height, channels: 1 } })
      .png()
      .toBuffer();
    layers.push({ input: layer, left: rect.left, top: rect.top });
  }
  if (!layers.length) return { data: src.data, blurred: 0 };
  const out = await sharp(src.data, rawInput(src)).composite(layers).raw().toBuffer({ resolveWithObject: true });
  // Compositing can add an alpha channel; drop it in a separate pass so the result is plain RGB.
  const data =
    out.info.channels === 3
      ? out.data
      : await sharp(out.data, { raw: { width: out.info.width, height: out.info.height, channels: out.info.channels } }).removeAlpha().raw().toBuffer();
  return { data, blurred: layers.length };
}

function encode(r: Raw): Promise<Buffer> {
  // sharp writes no EXIF/XMP/ICC unless asked to, so location and camera data are dropped.
  return sharp(r.data, rawInput(r)).jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer();
}

/** Decodes any supported image upright (EXIF orientation applied), flattened to RGB, at most MAX_OUTPUT_PX. */
export async function normalize(input: Buffer): Promise<Raw> {
  const { data, info } = await sharp(input, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: MAX_OUTPUT_PX, height: MAX_OUTPUT_PX, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) throw new Error(`Unexpected channel count ${info.channels}.`);
  return { data, width: info.width, height: info.height };
}

/**
 * Produces the customer-facing derivative of an original photo, or reports
 * that it needs an admin's review. Throws when the image can't be processed;
 * callers must treat a throw as a failure and publish nothing.
 */
export async function processImage(input: Buffer, opts: ProcessOptions = {}): Promise<ProcessResult> {
  const src = await normalize(input);

  if (opts.whole) {
    const smeared = await smear(src, { left: 0, top: 0, width: src.width, height: src.height }, Math.max(src.width, src.height) / 40);
    return { outcome: "ready", jpeg: await encode({ ...src, data: smeared }), heads: 0, mode: "whole", width: src.width, height: src.height };
  }

  const manual = !!opts.manualHeads?.length;
  const heads = manual ? opts.manualHeads!.map((h) => ellipseFromTap(h, src.width, src.height)) : await detectHeads(src.data, src.width, src.height);
  const { data, blurred } = await blurHeads(src, heads);
  if (blurred === 0) {
    return { outcome: "needs_review", reason: manual ? "The placed heads are outside the photo." : "No face or head was found automatically." };
  }
  return { outcome: "ready", jpeg: await encode({ ...src, data }), heads: blurred, mode: manual ? "manual" : "detected", width: src.width, height: src.height };
}
