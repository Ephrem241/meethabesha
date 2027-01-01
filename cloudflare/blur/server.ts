import { createServer } from "node:http";
import { processImage, type ProcessOptions } from "../../convex/imaging/engine";

/** HTTP front of the face-blur engine, run in the blur container. Only the blur Worker can reach it. */
const MAX_BYTES = 12 * 1024 * 1024;

// One photo at a time: detection uses a full CPU core and a lot of memory.
let last: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const next = last.then(job, job);
  last = next.catch(() => undefined);
  return next;
}

createServer(async (req, res) => {
  try {
    if (req.method !== "POST" || req.url !== "/process") return void res.writeHead(req.url === "/health" ? 200 : 404).end();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req as AsyncIterable<Buffer>) {
      size += c.length;
      if (size > MAX_BYTES) return void res.writeHead(413).end("File too large.");
      chunks.push(c);
    }
    const opts = JSON.parse(String(req.headers["x-blur-options"] ?? "{}")) as ProcessOptions;
    const result = await queued(() => processImage(Buffer.concat(chunks), opts));
    if (result.outcome === "needs_review") return void res.writeHead(200, { "X-Blur-Result": JSON.stringify(result) }).end();
    const { jpeg, ...meta } = result;
    res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": jpeg.length, "X-Blur-Result": JSON.stringify(meta) }).end(jpeg);
  } catch (err) {
    console.error("Blur failed", err);
    res.writeHead(422).end(err instanceof Error ? err.message : "Blur failed");
  }
}).listen(Number(process.env.PORT ?? 8080), () => console.log("blur ready"));
