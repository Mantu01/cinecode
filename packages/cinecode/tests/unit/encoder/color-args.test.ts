import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { resolveBinary } from "../../../dist/esm/binary/resolver.js";
import { requireFfmpeg } from "../../helpers/helpers.ts";
import { OUTPUT_FORMATS, OUTPUT_PLANS, type RenderFormat } from "../../../dist/esm/core/output-plan.js";
import { renderVideo } from "../../../dist/esm/pipeline/index.js";
import { buildSdrColorArgs, sdrTransferFor } from "../../../dist/esm/encoder/color-args.js";
import { buildVideoEncoderArgs, type EncoderOptions } from "../../../dist/esm/encoder/index.js";

const COLOUR_STRIPES = [
  { name: "red", rgb: [255, 0, 0] },
  { name: "green", rgb: [0, 255, 0] },
  { name: "blue", rgb: [0, 0, 255] },
  { name: "skin", rgb: [217, 155, 120] },
  { name: "grey", rgb: [128, 128, 128] },
  { name: "white", rgb: [255, 255, 255] },
];

const CODEC_CASES: readonly { codec: "h264" | "h265" | "vp9" | "av1" | "prores"; format: RenderFormat; extension: string; alpha?: boolean }[] = [
  { codec: "h264", format: "mp4", extension: ".mp4" },
  { codec: "h265", format: "mp4", extension: ".mp4" },
  { codec: "vp9", format: "webm", extension: ".webm" },
  { codec: "av1", format: "mp4", extension: ".mp4" },
  { codec: "prores", format: "prores", extension: ".mov" },
  { codec: "vp9", format: "webm-alpha", extension: ".webm", alpha: true },
  { codec: "prores", format: "prores-alpha", extension: ".mov", alpha: true },
];

function encoderOptions(format: RenderFormat, codec: EncoderOptions["codec"], alpha: boolean, outputPath: string): EncoderOptions {
  return {
    fps: 30,
    width: 320,
    height: 180,
    crf: 0,
    preset: "fast",
    pixFmt: "yuv420p",
    codec,
    backend: "software",
    format,
    alpha,
    outputPath,
    tempDir: ".",
    overwrite: true,
  };
}

async function writeColourCard(path: string, width: number, height: number): Promise<void> {
  const data = Buffer.allocUnsafe(width * height * 4);
  const stripeWidth = Math.floor(width / COLOUR_STRIPES.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const stripe = COLOUR_STRIPES[Math.min(COLOUR_STRIPES.length - 1, Math.floor(x / stripeWidth))]!;
      const offset = (y * width + x) * 4;
      data[offset] = stripe.rgb[0]!;
      data[offset + 1] = stripe.rgb[1]!;
      data[offset + 2] = stripe.rgb[2]!;
      data[offset + 3] = 255;
    }
  }
  await writeFile(path, data);
}

function probeTags(file: string): { matrix: string | null; primaries: string | null; transfer: string | null; range: string | null } {
  const result = spawnSync(
    resolveBinary("ffprobe").path,
    ["-v", "error", "-show_entries", "stream=color_space,color_primaries,color_transfer,color_range:frame=color_range", "-of", "json", file],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout) as {
    streams?: { color_space?: string; color_primaries?: string; color_transfer?: string; color_range?: string }[];
    frames?: { color_range?: string }[];
  };
  const stream = parsed.streams?.[0] ?? {};
  const frame = parsed.frames?.[0] ?? {};
  return {
    matrix: stream.color_space ?? null,
    primaries: stream.color_primaries ?? null,
    transfer: stream.color_transfer ?? null,
    range: stream.color_range ?? frame.color_range ?? null,
  };
}

test("SDR plans declare Rec.709 tags and RGB plans declare none", () => {
  for (const format of OUTPUT_FORMATS) {
    const plan = OUTPUT_PLANS[format];
    if (plan.strategy === "stream") {
      assert.ok(plan.colorTags, `${format} needs colour tags`);
      assert.equal(plan.colorTags.matrix, "bt709", format);
      assert.equal(plan.colorTags.primaries, "bt709", format);
      assert.equal(plan.colorTags.range, "tv", format);
    } else if (format !== "jpg") {
      assert.equal(plan.colorTags, null, `${format} is RGB`);
    }
  }
  assert.equal(OUTPUT_PLANS.jpg.colorTags?.range, "pc");
});

test("the SDR builder emits one conversion filter and the four tags", () => {
  const args = buildSdrColorArgs(OUTPUT_PLANS.mp4, { pixFmt: "yuv420p" });
  assert.deepEqual(args, [
    "-vf",
    "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-color_range",
    "tv",
  ]);
  const srgb = buildSdrColorArgs(OUTPUT_PLANS.mp4, { pixFmt: "yuv420p", transfer: "iec61966-2-1" });
  assert.equal(srgb[srgb.indexOf("-color_trc") + 1], "iec61966-2-1");
  assert.equal(sdrTransferFor({ enabled: true, outputColorSpace: "srgb" }), "iec61966-2-1");
  assert.equal(sdrTransferFor({ enabled: false, outputColorSpace: "srgb" }), "bt709");
});

test("HDR arguments stay byte-identical and skip the SDR filter", () => {
  const args = buildVideoEncoderArgs({
    ...encoderOptions("mp4", "h265", false, "out.mp4"),
    hdr: { colorPrimaries: "bt2020", transfer: "hlg", matrix: "bt2020nc" },
  });
  assert.ok(!args.includes("-vf"), args.join(" "));
  const start = args.indexOf("-color_primaries");
  assert.deepEqual(args.slice(start, start + 6), [
    "-color_primaries",
    "bt2020",
    "-color_trc",
    "arib-std-b67",
    "-colorspace",
    "bt2020nc",
  ]);
  assert.ok(!args.includes("-color_range"));
});

test("every SDR codec round trips within one level with the four tags", async (t) => {
  if (!requireFfmpeg(t)) return;
  const dir = await mkdtemp(join(tmpdir(), "cinecode-colour-"));
  const width = 320;
  const height = 180;
  try {
    const card = join(dir, "card.rgba");
    await writeColourCard(card, width, height);
    for (const entry of CODEC_CASES) {
      const outputPath = join(dir, `colour-${entry.format}${entry.extension}`);
      const args = buildVideoEncoderArgs(encoderOptions(entry.format, entry.codec, entry.alpha === true, outputPath));
      const encoded = spawnSync(
        resolveBinary("ffmpeg").path,
        [
          "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", entry.alpha ? "rgba" : "rgb0",
          "-s", `${width}x${height}`, "-r", "30", "-i", card, "-frames:v", "1", ...args,
        ],
        { encoding: "utf8" },
      );
      assert.equal(encoded.status, 0, `${entry.format}: ${encoded.stderr}`);

      const tags = probeTags(outputPath);
      assert.deepEqual(tags, { matrix: "bt709", primaries: "bt709", transfer: "bt709", range: "tv" }, entry.format);

      const decodedPath = join(dir, `decoded-${entry.format}.rgb`);
      const decoded = spawnSync(
        resolveBinary("ffmpeg").path,
        [
          "-y", "-v", "error", "-i", outputPath, "-frames:v", "1",
          "-vf", "scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=accurate_rnd+full_chroma_int,format=rgb24",
          "-f", "rawvideo", decodedPath,
        ],
        { encoding: "utf8" },
      );
      assert.equal(decoded.status, 0, `${entry.format}: ${decoded.stderr}`);

      const pixels = await readFile(decodedPath);
      const stripeWidth = Math.floor(width / COLOUR_STRIPES.length);
      const row = Math.floor(height / 2);
      let maxChannelError = 0;
      for (let index = 0; index < COLOUR_STRIPES.length; index += 1) {
        const stripe = COLOUR_STRIPES[index]!;
        const offset = (row * width + Math.min(width - 1, Math.floor((index + 0.5) * stripeWidth))) * 3;
        for (let channel = 0; channel < 3; channel += 1) {
          maxChannelError = Math.max(maxChannelError, Math.abs((pixels[offset + channel] ?? 0) - stripe.rgb[channel]!));
        }
      }
      assert.ok(maxChannelError <= 1, `${entry.format} colour error ${maxChannelError}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("end-to-end background #336699 renders within one level and carries BT.709 tags", async (t) => {
  if (!requireFfmpeg(t)) return;
  const dir = await mkdtemp(join(tmpdir(), "cinecode-colour-e2e-"));
  const width = 64;
  const height = 64;
  try {
    const outputPath = join(dir, "bg.mp4");
    await renderVideo({
      composition: {
        name: "bg-336699",
        width,
        height,
        fps: 10,
        duration: 0.2,
        background: "#336699",
        audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
        rootTimeline: { tracks: [{ name: "visual", kind: "visual", clips: [] }] },
      },
      outputPath,
      cacheDir: join(dir, "cache"),
      seed: 1,
      concurrency: 1,
      chunkSize: 2,
      quality: "lossless",
      format: "mp4",
      overwrite: true,
      fresh: true,
      noCache: true,
      silent: true,
    });

    assert.deepEqual(probeTags(outputPath), { matrix: "bt709", primaries: "bt709", transfer: "bt709", range: "tv" });

    const decodedPath = join(dir, "decoded.rgb");
    const decoded = spawnSync(
      resolveBinary("ffmpeg").path,
      [
        "-y", "-v", "error", "-i", outputPath, "-frames:v", "1",
        "-vf", "scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=accurate_rnd+full_chroma_int,format=rgb24",
        "-f", "rawvideo", decodedPath,
      ],
      { encoding: "utf8" },
    );
    assert.equal(decoded.status, 0, decoded.stderr);

    const pixels = await readFile(decodedPath);
    const offset = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 3;
    const expected = [0x33, 0x66, 0x99];
    for (let channel = 0; channel < 3; channel += 1) {
      const error = Math.abs((pixels[offset + channel] ?? 0) - expected[channel]!);
      assert.ok(error <= 1, `channel ${channel} error ${error} (got ${pixels[offset + channel]}, expected ${expected[channel]})`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
