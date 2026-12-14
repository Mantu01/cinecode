import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildTrialEncodeArgs,
  pickHardwareBackend,
  probeHardwareEncoders,
  resetHwProfileCache,
  type HwEncoderSpec,
} from "../../../dist/esm/encoder/hw-probe.js";
import type { FfmpegCapabilities } from "../../../dist/esm/binary/capabilities.js";

function makeCaps(hardwareEncoders: readonly string[], sha256 = "a".repeat(64)): FfmpegCapabilities {
  return {
    version: "8.1.2",
    majorVersion: 8,
    sha256,
    encoders: ["libx264", "libx265", "libsvtav1", ...hardwareEncoders],
    filters: ["libvmaf"],
    hardwareEncoders,
    keyEncoders: {
      h264: true,
      hevc: true,
      av1: true,
      svtAv1: true,
      vp9: false,
      prores: false,
      ffv1: false,
    },
    hasLibvmaf: true,
    hasLibass: true,
    hasZimg: true,
  };
}

test("probeHardwareEncoders only trial-encodes binary encoders and caches to hw-profile.json", () => {
  resetHwProfileCache();
  const cacheDir = mkdtempSync(join(tmpdir(), "cinecode-hw-probe-"));
  try {
    let calls = 0;
    const caps = makeCaps(["h264_nvenc", "hevc_nvenc", "h264_qsv"]);
    const profile1 = probeHardwareEncoders({
      ffmpegPath: "ffmpeg",
      cacheDir,
      capabilities: caps,
      driverIdentity: "nvidia:RTX4090,560.70",
      runTrial: (_path, spec) => {
        calls += 1;
        return spec.vendor === "nvenc"
          ? { ok: true, durationMs: 12 }
          : { ok: false, durationMs: 5, reason: "device unavailable" };
      },
    });

    assert.equal(calls, 3);
    assert.equal(existsSync(join(cacheDir, "hw-profile.json")), true);
    const saved = JSON.parse(readFileSync(join(cacheDir, "hw-profile.json"), "utf8"));
    assert.equal(saved.driverIdentity, "nvidia:RTX4090,560.70");
    assert.equal(pickHardwareBackend(profile1, "h264"), "nvenc");
    assert.equal(pickHardwareBackend(profile1, "h265"), "nvenc");
    assert.equal(pickHardwareBackend(profile1, "av1"), null);

    // Second call with same sha256 + driverIdentity hits cache
    const profile2 = probeHardwareEncoders({
      ffmpegPath: "ffmpeg",
      cacheDir,
      capabilities: caps,
      driverIdentity: "nvidia:RTX4090,560.70",
      runTrial: () => {
        calls += 1;
        return { ok: true, durationMs: 1 };
      },
    });
    assert.equal(calls, 3);
    assert.equal(profile2.probedAt, profile1.probedAt);

    // Driver change invalidates cache
    probeHardwareEncoders({
      ffmpegPath: "ffmpeg",
      cacheDir,
      capabilities: caps,
      driverIdentity: "nvidia:RTX4090,561.00",
      runTrial: () => {
        calls += 1;
        return { ok: true, durationMs: 1 };
      },
    });
    assert.equal(calls, 6);
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

test("buildTrialEncodeArgs emits 256x256 1-frame lavfi args and vaapi device", () => {
  const nvSpec: HwEncoderSpec = { encoder: "h264_nvenc", vendor: "nvenc", codec: "h264" };
  const nvArgs = buildTrialEncodeArgs(nvSpec);
  assert.ok(nvArgs.includes("color=c=black:s=256x256:d=0.04:r=25"));
  assert.ok(nvArgs.includes("h264_nvenc"));

  const vaSpec: HwEncoderSpec = { encoder: "h264_vaapi", vendor: "vaapi", codec: "h264" };
  const vaArgs = buildTrialEncodeArgs(vaSpec);
  assert.ok(vaArgs.includes("-vaapi_device"));
  assert.ok(vaArgs.includes("/dev/dri/renderD128"));
});

test("config validation accepts encoder names in hardwareAcceleration and rejects removed av1Encoder", async () => {
  const { validateAuthoringConfig } = await import("../../../dist/esm/config/validator.js");
  const ok = validateAuthoringConfig({ render: { hardwareAcceleration: "h264_nvenc", content: "graphics" } });
  assert.equal(ok.errors.length, 0);

  const bad = validateAuthoringConfig({ render: { av1Encoder: "libaom-av1" } });
  assert.equal(bad.errors.length, 1);
  assert.equal(bad.errors[0]?.code, "CC1002");
  assert.match(bad.errors[0]?.message ?? "", /SVT-AV1/);
});
