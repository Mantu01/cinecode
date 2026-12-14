import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { scanSystemPathForExecutable } from "../../../dist/esm/binary/path-scan.js";
import { computeFileSha256 } from "../../../dist/esm/binary/capabilities.js";
import { resolveVaapiDevice } from "../../../dist/esm/encoder/vaapi-device.js";
import { resolveVideoEncoding } from "../../../dist/esm/core/quality.js";
import { DecodeFrameStore } from "../../../dist/esm/media/decode-spill.js";
import { FontFallbackResolver } from "../../../dist/esm/renderer/text/font-fallback.js";
import { installProjectBinaries } from "../../../dist/esm/binary/installer.js";
import { ErrorCode } from "../../../dist/esm/errors/codes.js";

test("pure-Node PATH scan finds executables across win32 PATHEXT and POSIX without spawning", () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-path-scan-"));
  try {
    const binDir = join(dir, "bin");
    mkdirSync(binDir, { recursive: true });
    const winExe = join(binDir, "ffmpeg.EXE");
    writeFileSync(winExe, "stub");
    const foundWin = scanSystemPathForExecutable("ffmpeg", {
      platform: "win32",
      pathEnv: binDir,
      pathextEnv: ".COM;.EXE",
      isExecutable: () => true,
    });
    assert.equal(foundWin?.toLowerCase(), winExe.toLowerCase());

    const foundPosix = scanSystemPathForExecutable("ffprobe", {
      platform: "linux",
      pathEnv: "/opt/tools:/usr/local/bin",
      isFile: (p) => p.replace(/\\/g, "/") === "/usr/local/bin/ffprobe",
      isExecutable: () => true,
    });
    assert.equal(foundPosix?.replace(/\\/g, "/"), "/usr/local/bin/ffprobe");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("computeFileSha256 streams multi-chunk files identically to createHash", () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-sha-stream-"));
  try {
    const file = join(dir, "large.bin");
    const payload = Buffer.alloc(300 * 1024, 0x5a);
    payload[100000] = 0x33;
    writeFileSync(file, payload);
    const expected = createHash("sha256").update(payload).digest("hex");
    assert.equal(computeFileSha256(file), expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("VAAPI device resolver honors CINECODE_VAAPI_DEVICE and fallback, and strict HW throws CC4002", () => {
  const prev = process.env.CINECODE_VAAPI_DEVICE;
  try {
    process.env.CINECODE_VAAPI_DEVICE = "/dev/dri/renderD129";
    assert.equal(resolveVaapiDevice(), "/dev/dri/renderD129");
    delete process.env.CINECODE_VAAPI_DEVICE;
    assert.ok(resolveVaapiDevice().startsWith("/dev/dri/renderD"));
  } finally {
    if (prev !== undefined) process.env.CINECODE_VAAPI_DEVICE = prev;
    else delete process.env.CINECODE_VAAPI_DEVICE;
  }

  assert.throws(
    () => resolveVideoEncoding({ render: { hardwareAcceleration: "nvenc" } as never, strict: true }),
    (err: { code?: string }) => err.code === ErrorCode.CC4002,
  );
  const autoFallback = resolveVideoEncoding({ render: { hardwareAcceleration: "nvenc" } as never, strict: false });
  assert.equal(autoFallback.backend, "software");
});

test("installer stages downloads atomically and rejects bad checksum before writing target", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-install-atomic-"));
  try {
    const projectRoot = join(dir, "proj");
    mkdirSync(projectRoot, { recursive: true });
    const srcA = join(dir, "ffmpeg-src");
    const srcB = join(dir, "ffprobe-src");
    writeFileSync(srcA, "binary-a");
    writeFileSync(srcB, "binary-b");

    await assert.rejects(
      () =>
        installProjectBinaries({
          projectRoot,
          sources: { ffmpeg: srcA, ffprobe: srcB },
          expectedSha256: { ffmpeg: "0".repeat(64), ffprobe: "0".repeat(64) },
        }),
      (err: { code?: string }) => err.code === ErrorCode.CC7004,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("DecodeFrameStore hashes overly long cache keys safely and FontFallbackResolver has no phantom bundled fonts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-spill-len-"));
  try {
    const store = new DecodeFrameStore(dir, 16, 4096);
    const deepSrc = `C:/very/${"nested/".repeat(40)}clip.mp4`;
    store.store(deepSrc, 1, { width: 4, height: 4, format: "rgba", buffer: Buffer.alloc(64, 1) });
    store.store(deepSrc, 2, { width: 4, height: 4, format: "rgba", buffer: Buffer.alloc(64, 2) });
    assert.equal(store.spillCount, 1);
    const restored = await store.tryRead(`${deepSrc}@1`);
    assert.ok(restored && restored.buffer.byteLength === 64);

    const resolver = new FontFallbackResolver({ useSystemFonts: false });
    const emojiRuns = resolver.segment("🎉", { fontFamily: "Cinecode Sans", fontWeight: "normal", fontStyle: "normal", fontSize: 24 });
    assert.ok(emojiRuns.every((r) => r.fontFamily !== "Cinecode Emoji"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
