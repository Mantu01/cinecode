import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildCapabilitiesFromOutputs,
  computeFileSha256,
  meetsMinimumFfmpegRequirements,
  parseFfmpegEncoders,
  parseFfmpegFilters,
  parseFfmpegVersion,
  resetCapabilityCache,
  verifyBinaryIntegrity,
} from "../../../dist/esm/binary/capabilities.js";

const FIXTURE_VERSION = [
  "ffmpeg version 8.1.2 Copyright (c) 2000-2026 the FFmpeg developers",
  "built with gcc 13",
].join("\n");

const FIXTURE_ENCODERS = [
  "Encoders:",
  " V..... libx264              libx264 H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10",
  " V..... libx265              libx265 H.265 / HEVC",
  " V..... libsvtav1            SVT-AV1(Scalable Video Technology for AV1) encoder",
  " V..... libvpx-vp9           libvpx VP9",
  " V..... prores_ks            Apple ProRes (iCodec Pro)",
  " V..... h264_nvenc           NVIDIA NVENC H.264 encoder",
  " V..... hevc_amf             AMD AMF HEVC encoder",
].join("\n");

const FIXTURE_FILTERS = [
  "Filters:",
  " ... libvmaf           VV->V      Calculate the VMAF between two video streams.",
  " ... ass               V->V       Render ASS subtitles onto input video using libass.",
  " ... zscale            V->V       Apply resizing, colorspace and bit depth conversion.",
].join("\n");

test("capability parsers extract version, encoders, filters, and hardware encoders", () => {
  const version = parseFfmpegVersion(FIXTURE_VERSION);
  assert.equal(version.version, "8.1.2");
  assert.equal(version.majorVersion, 8);

  const encoders = parseFfmpegEncoders(FIXTURE_ENCODERS);
  assert.equal(encoders.includes("libsvtav1"), true);
  assert.equal(encoders.includes("h264_nvenc"), true);

  const filters = parseFfmpegFilters(FIXTURE_FILTERS);
  assert.equal(filters.includes("libvmaf"), true);
  assert.equal(filters.includes("zscale"), true);

  const caps = buildCapabilitiesFromOutputs(
    FIXTURE_VERSION,
    FIXTURE_ENCODERS,
    FIXTURE_FILTERS,
    "a".repeat(64),
  );
  assert.equal(caps.keyEncoders.svtAv1, true);
  assert.equal(caps.keyEncoders.h264, true);
  assert.equal(caps.keyEncoders.hevc, true);
  assert.equal(caps.keyEncoders.vp9, true);
  assert.equal(caps.keyEncoders.prores, true);
  assert.equal(caps.hasLibvmaf, true);
  assert.equal(caps.hasLibass, true);
  assert.equal(caps.hasZimg, true);
  assert.deepEqual(caps.hardwareEncoders, ["h264_nvenc", "hevc_amf"]);

  const xbdEncoders = parseFfmpegEncoders([
    " V.XBD. h264_vaapi           VAAPI H.264 encoder",
    " VF.BD. libx264_extra        Experimental H.264 encoder",
  ].join("\n"));
  assert.deepEqual(xbdEncoders, ["h264_vaapi", "libx264_extra"]);

  assert.equal(meetsMinimumFfmpegRequirements(caps).ok, true);
  assert.equal(meetsMinimumFfmpegRequirements(caps, 9).ok, false);
});

test("verifyBinaryIntegrity caches sha256 verification in cacheDir", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cinecode-cap-"));
  const file = join(dir, "dummy-bin");
  try {
    resetCapabilityCache();
    await writeFile(file, "cinecode-test-binary");
    const expected = computeFileSha256(file);

    const first = verifyBinaryIntegrity(file, expected, dir);
    assert.equal(first.ok, true);
    assert.equal(first.cached, false);

    const second = verifyBinaryIntegrity(file, expected, dir);
    assert.equal(second.ok, true);
    assert.equal(second.cached, true);
  } finally {
    resetCapabilityCache();
    await rm(dir, { recursive: true, force: true });
  }
});
