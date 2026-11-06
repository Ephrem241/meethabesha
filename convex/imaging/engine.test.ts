// @vitest-environment node
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { normalize, processImage } from "./engine";

/** A noisy RGB test image: high local variance everywhere, so any blur is easy to measure. */
async function noiseImage(width: number, height: number, opts: { orientation?: number } = {}) {
  const data = Buffer.alloc(width * height * 3);
  let seed = 12345;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = seed % 256;
  }
  let img = sharp(data, { raw: { width, height, channels: 3 } });
  if (opts.orientation) img = img.withMetadata({ orientation: opts.orientation });
  return await img.jpeg({ quality: 95 }).toBuffer();
}

/** Mean and variance of the luminance of a square patch centred on (cx, cy). */
function patchStats(raw: { data: Buffer; width: number }, cx: number, cy: number, r = 8) {
  const vals: number[] = [];
  for (let y = Math.round(cy - r); y < cy + r; y++) {
    for (let x = Math.round(cx - r); x < cx + r; x++) {
      const i = (y * raw.width + x) * 3;
      vals.push(0.299 * raw.data[i] + 0.587 * raw.data[i + 1] + 0.114 * raw.data[i + 2]);
    }
  }
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  return { mean, variance: vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length };
}

/** Mean absolute difference between two same-sized raw images over a patch. */
function patchDiff(a: { data: Buffer; width: number }, b: { data: Buffer; width: number }, cx: number, cy: number, r = 8) {
  let sum = 0;
  let n = 0;
  for (let y = Math.round(cy - r); y < cy + r; y++) {
    for (let x = Math.round(cx - r); x < cx + r; x++) {
      const i = (y * a.width + x) * 3;
      for (let c = 0; c < 3; c++, n++) sum += Math.abs(a.data[i + c] - b.data[i + c]);
    }
  }
  return sum / n;
}

describe("server face blur engine", () => {
  test("blurs every placed head and leaves the rest of the photo alone", async () => {
    const input = await noiseImage(600, 400);
    const before = await normalize(input);
    const heads = [
      { x: 0.25, y: 0.35, size: 0.08 },
      { x: 0.7, y: 0.4, size: 0.08 },
    ];
    const r = await processImage(input, { manualHeads: heads });
    expect(r.outcome).toBe("ready");
    if (r.outcome !== "ready") return;
    expect(r.heads).toBe(2);
    expect(r.mode).toBe("manual");
    const after = await normalize(r.jpeg);
    for (const h of heads) {
      // Inside each head: the noise is smeared flat.
      expect(patchStats(before, h.x * 600, h.y * 400).variance).toBeGreaterThan(400);
      expect(patchStats(after, h.x * 600, h.y * 400).variance).toBeLessThan(40);
    }
    // Away from the heads (body and background): nearly unchanged (only JPEG noise).
    for (const [x, y] of [[300, 350], [40, 380], [560, 30]]) {
      expect(patchDiff(before, after, x, y)).toBeLessThan(25);
      expect(patchStats(after, x, y).variance).toBeGreaterThan(300);
    }
    // The soft edge only fades OUTSIDE the head: near the inside of its edge the blur is at full
    // strength, and just past the feather the photo is untouched.
    const [h] = heads;
    const rx = h.size * 600;
    expect(patchStats(after, h.x * 600 + rx * 0.85, h.y * 400, 3).variance).toBeLessThan(60);
    expect(patchDiff(before, after, h.x * 600 + rx * 1.3, h.y * 400, 3)).toBeLessThan(25);
  });

  test("whole-photo blur leaves nothing recognisable", async () => {
    const input = await noiseImage(400, 300);
    const r = await processImage(input, { whole: true });
    expect(r.outcome).toBe("ready");
    if (r.outcome !== "ready") return;
    expect(r.mode).toBe("whole");
    const after = await normalize(r.jpeg);
    for (const [x, y] of [[50, 50], [200, 150], [350, 250]]) expect(patchStats(after, x, y).variance).toBeLessThan(40);
  });

  test("applies EXIF orientation and strips all metadata from the output", async () => {
    const input = await noiseImage(300, 200, { orientation: 6 });
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const r = await processImage(input, { whole: true });
    if (r.outcome !== "ready") throw new Error("expected a derivative");
    const meta = await sharp(r.jpeg).metadata();
    expect([meta.width, meta.height]).toEqual([200, 300]);
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(meta.format).toBe("jpeg");
  });

  test("large photos are scaled down to the published size", async () => {
    const input = await noiseImage(3000, 1500);
    const r = await processImage(input, { whole: true });
    if (r.outcome !== "ready") throw new Error("expected a derivative");
    expect([r.width, r.height]).toEqual([2048, 1024]);
  });

  test("rejects files that are not images", async () => {
    await expect(processImage(Buffer.from("definitely not an image"))).rejects.toThrow();
  });

  test("a photo with no face is quarantined instead of published", { timeout: 120_000 }, async () => {
    const plain = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 120, g: 160, b: 200 } } }).jpeg().toBuffer();
    const r = await processImage(plain);
    expect(r.outcome).toBe("needs_review");
  });

  test("detects and blurs every face in a group photo", { timeout: 180_000 }, async () => {
    // Public-domain NASA crew portrait: six people standing, faces small in the frame.
    const input = await readFile(new URL("./fixtures/nasa-crew-6.jpg", import.meta.url));
    const before = await normalize(input);
    const r = await processImage(input);
    expect(r.outcome).toBe("ready");
    if (r.outcome !== "ready") return;
    expect(r.mode).toBe("detected");
    expect(r.heads).toBeGreaterThanOrEqual(6);
    const after = await normalize(r.jpeg);
    // Approximate face centres (eyes/nose) of the six people in the 1280×1024 fixture.
    const faces = [[172, 165], [362, 185], [559, 150], [740, 158], [923, 185], [1107, 125]];
    for (const [x, y] of faces) {
      const b = patchStats(before, x, y, 10);
      const a = patchStats(after, x, y, 10);
      expect(a.variance, `face at ${x},${y} should be smeared`).toBeLessThan(b.variance * 0.35);
    }
    // The bodies (blue flight suits and patches) stay sharp.
    for (const [x, y] of [[172, 420], [559, 420], [923, 420]]) expect(patchDiff(before, after, x, y, 10)).toBeLessThan(12);
  });
});
