import assert from "node:assert/strict";
import { test } from "node:test";
import { buildVideoEncoderArgs } from "../../../dist/esm/encoder/index.js";
import { listPresetIds, PLATFORM_PRESET_MAP, validatePreset, type PlatformPresetId } from "../../../dist/esm/encoder/platform-presets.js";
import { codecPixFmt } from "../../../dist/esm/core/output-plan.js";

for (const id of listPresetIds()) {
  test(`platform preset "${id}" passes validation and generates expected arguments`, () => {
    assert.equal(validatePreset(id), null, id);
    const preset = PLATFORM_PRESET_MAP[id as PlatformPresetId];
    assert.ok(preset.width > 0 && preset.height > 0 && preset.fps > 0, id);

    if (preset.format === "gif" || preset.format === "webp") {
      assert.equal(preset.audio.codec, "none", id);
      return;
    }

    assert.ok(preset.audio.sampleRate >= 48000, id);
    const args = buildVideoEncoderArgs({
      fps: preset.fps,
      width: preset.width,
      height: preset.height,
      crf: preset.video.crf,
      preset: preset.video.encoderPreset,
      pixFmt: codecPixFmt(preset.video.codec),
      codec: preset.video.codec,
      format: preset.format,
      alpha: preset.format === "prores-alpha",
      outputPath: `out${preset.extension}`,
      tempDir: "/tmp/cinecode-preset-test",
      overwrite: true,
    });

    if (preset.video.codec === "h264") {
      assert.ok(args.includes("libx264"), id);
      assert.ok(args.includes("-profile:v") && args[args.indexOf("-profile:v") + 1] === "high", id);
      assert.ok(args.includes("-movflags") && args[args.indexOf("-movflags") + 1] === "+faststart", id);
      assert.ok(args.includes("-g") && args[args.indexOf("-g") + 1] === String(preset.fps * 2), id);
    } else if (preset.video.codec === "h265") {
      assert.ok(args.includes("libx265"), id);
      assert.ok(args.includes("-tag:v") && args[args.indexOf("-tag:v") + 1] === "hvc1", id);
      assert.ok(args.includes("-g") && args[args.indexOf("-g") + 1] === String(preset.fps * 2), id);
    } else if (preset.video.codec === "prores") {
      assert.ok(args.includes("prores_ks"), id);
      const expectedProfile = preset.format === "prores-alpha" ? "4" : "3";
      assert.ok(args.includes("-profile:v") && args[args.indexOf("-profile:v") + 1] === expectedProfile, id);
      assert.ok(args.includes("-movflags") && args[args.indexOf("-movflags") + 1] === "+faststart+write_colr", id);
    }
  });
}
