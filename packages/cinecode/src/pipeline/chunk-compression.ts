import { promisify } from "node:util";
import zlib from "node:zlib";
import { createError, ErrorCode } from "../errors/index.js";

const deflateRawAsync = promisify(zlib.deflateRaw);
const inflateRawAsync = promisify(zlib.inflateRaw);

const MAGIC = Buffer.from("CCK1", "ascii");
const CODEC_RAW = 0;
const CODEC_DEFLATE = 1;
const CODEC_ZSTD = 2;
const HEADER_BYTES = 9;

interface ZstdFns {
  compress?: (data: Uint8Array) => Buffer;
  decompress?: (data: Uint8Array) => Buffer;
}

const zstd = zlib as unknown as {
  zstdCompressSync?: (data: Uint8Array, options?: Record<string, unknown>) => Buffer;
  zstdDecompressSync?: (data: Uint8Array) => Buffer;
  zstdCompress?: (data: Uint8Array, options: Record<string, unknown>, cb: (err: Error | null, res: Buffer) => void) => void;
  zstdDecompress?: (data: Uint8Array, cb: (err: Error | null, res: Buffer) => void) => void;
  constants?: { ZSTD_c_compressionLevel?: number };
};

const zstdFns: ZstdFns = {
  compress: typeof zstd.zstdCompressSync === "function"
    ? (data: Uint8Array) =>
        zstd.zstdCompressSync!(
          data,
          zstd.constants?.ZSTD_c_compressionLevel !== undefined
            ? { params: { [zstd.constants.ZSTD_c_compressionLevel]: 3 } }
            : undefined,
        )
    : undefined,
  decompress: typeof zstd.zstdDecompressSync === "function"
    ? (data: Uint8Array) => zstd.zstdDecompressSync!(data)
    : undefined,
};

function packCompressedChunk(codec: number, rawLength: number, body: Buffer): Buffer {
  const out = Buffer.allocUnsafe(HEADER_BYTES + body.length);
  MAGIC.copy(out, 0);
  out.writeUInt8(codec, 4);
  out.writeUInt32BE(rawLength, 5);
  body.copy(out, HEADER_BYTES);
  return out;
}

function packRawChunk(frames: readonly { readonly index: number; readonly buffer: Buffer }[]): Buffer {
  const tableSize = 4 + frames.length * 8;
  let totalBytes = tableSize;
  for (const frame of frames) totalBytes += frame.buffer.length;

  const raw = Buffer.allocUnsafe(totalBytes);
  raw.writeUInt32BE(frames.length, 0);
  let tableCursor = 4;
  let dataCursor = tableSize;
  for (const frame of frames) {
    raw.writeInt32BE(frame.index, tableCursor);
    raw.writeUInt32BE(frame.buffer.length, tableCursor + 4);
    frame.buffer.copy(raw, dataCursor);
    tableCursor += 8;
    dataCursor += frame.buffer.length;
  }
  return raw;
}

function unpackRawChunk(raw: Buffer): { index: number; buffer: Buffer }[] {
  if (raw.length < 4) {
    throw createError(ErrorCode.CC4007, { path: "chunk", reason: "Corrupt chunk payload: truncated frame count" });
  }
  const count = raw.readUInt32BE(0);
  const dataStart = 4 + count * 8;
  if (raw.length < dataStart) {
    throw createError(ErrorCode.CC4007, { path: "chunk", reason: "Corrupt chunk payload: truncated frame table" });
  }
  const frames: { index: number; buffer: Buffer }[] = [];
  let cursor = dataStart;
  for (let position = 0; position < count; position += 1) {
    const tableOffset = 4 + position * 8;
    const frameIndex = raw.readInt32BE(tableOffset);
    const length = raw.readUInt32BE(tableOffset + 4);
    if (cursor + length > raw.length) {
      throw createError(ErrorCode.CC4007, { path: "chunk", reason: `Corrupt chunk payload: frame ${frameIndex} out of bounds` });
    }
    frames.push({ index: frameIndex, buffer: Buffer.from(raw.subarray(cursor, cursor + length)) });
    cursor += length;
  }
  return frames;
}

function validateDecodedChunk(raw: Buffer, expectedRawLength: number): { index: number; buffer: Buffer }[] {
  if (raw.length !== expectedRawLength) {
    throw createError(ErrorCode.CC4007, {
      path: "chunk",
      reason: `Chunk decompressed size mismatch (${raw.length} !== ${expectedRawLength})`,
    });
  }
  return unpackRawChunk(raw);
}

const MIN_COMPRESS_BYTES = 8192;

/** Serializes and losslessly compresses a frame chunk using zstd/deflate when beneficial. */
export function compressChunkPayload(
  frames: readonly { readonly index: number; readonly buffer: Buffer }[],
): Buffer {
  const raw = packRawChunk(frames);
  let codec = CODEC_RAW;
  let body: Buffer = raw;

  if (raw.length > MIN_COMPRESS_BYTES) {
    try {
      if (zstdFns.compress) {
        const candidate = zstdFns.compress(raw);
        if (candidate.length + HEADER_BYTES < raw.length) {
          codec = CODEC_ZSTD;
          body = candidate;
        }
      } else {
        const candidate = zlib.deflateRawSync(raw, { level: 1 });
        if (candidate.length + HEADER_BYTES < raw.length) {
          codec = CODEC_DEFLATE;
          body = candidate;
        }
      }
    } catch {
      // Note: compression fallback keeps raw chunk intact on codec error
    }
  }

  const out = Buffer.allocUnsafe(HEADER_BYTES + body.length);
  MAGIC.copy(out, 0);
  out.writeUInt8(codec, 4);
  out.writeUInt32BE(raw.length, 5);
  body.copy(out, HEADER_BYTES);
  return out;
}

/** Decompresses a stored chunk payload (supports current CCK1 and legacy uncompressed formats). */
export function decompressChunkPayload(stored: Buffer): { index: number; buffer: Buffer }[] {
  if (stored.length >= HEADER_BYTES && stored.subarray(0, 4).equals(MAGIC)) {
    const codec = stored.readUInt8(4);
    const expectedRawLength = stored.readUInt32BE(5);
    const body = stored.subarray(HEADER_BYTES);
    let raw: Buffer;
    if (codec === CODEC_RAW) {
      raw = body;
    } else if (codec === CODEC_DEFLATE) {
      raw = zlib.inflateRawSync(body);
    } else if (codec === CODEC_ZSTD) {
      if (!zstdFns.decompress) {
        throw createError(ErrorCode.CC4007, { path: "chunk", reason: "Zstd decompression unavailable in this Node runtime" });
      }
      raw = zstdFns.decompress(body);
    } else {
      throw createError(ErrorCode.CC4007, { path: "chunk", reason: `Unsupported chunk compression codec: ${codec}` });
    }
    return validateDecodedChunk(raw, expectedRawLength);
  }
  return unpackRawChunk(stored);
}

/** Asynchronously compresses a frame chunk without stalling the Node event loop. */
export async function compressChunkPayloadAsync(
  frames: readonly { readonly index: number; readonly buffer: Buffer }[],
): Promise<Buffer> {
  const raw = packRawChunk(frames);
  let codec = CODEC_RAW;
  let body: Buffer = raw;
  if (raw.length > MIN_COMPRESS_BYTES) {
    try {
      if (typeof zstd.zstdCompress === "function") {
        const opts = zstd.constants?.ZSTD_c_compressionLevel !== undefined
          ? { params: { [zstd.constants.ZSTD_c_compressionLevel]: 3 } }
          : {};
        const candidate = await new Promise<Buffer>((res, rej) => {
          zstd.zstdCompress!(raw, opts, (err, buf) => (err ? rej(err) : res(buf)));
        });
        if (candidate.length + HEADER_BYTES < raw.length) {
          codec = CODEC_ZSTD;
          body = candidate;
        }
      } else {
        const candidate = await deflateRawAsync(raw, { level: 3 });
        if (candidate.length + HEADER_BYTES < raw.length) {
          codec = CODEC_DEFLATE;
          body = candidate;
        }
      }
    } catch {
      // Note: compression fallback keeps raw chunk intact on codec error
    }
  }
  return packCompressedChunk(codec, raw.length, body);
}

/** Asynchronously decompresses a stored chunk payload. */
export async function decompressChunkPayloadAsync(stored: Buffer): Promise<{ index: number; buffer: Buffer }[]> {
  if (stored.length >= HEADER_BYTES && stored.subarray(0, 4).equals(MAGIC)) {
    const codec = stored.readUInt8(4);
    const expectedRawLength = stored.readUInt32BE(5);
    const body = stored.subarray(HEADER_BYTES);
    let raw: Buffer;
    if (codec === CODEC_RAW) {
      raw = body;
    } else if (codec === CODEC_DEFLATE) {
      raw = await inflateRawAsync(body);
    } else if (codec === CODEC_ZSTD) {
      if (typeof zstd.zstdDecompress === "function") {
        raw = await new Promise<Buffer>((res, rej) => {
          zstd.zstdDecompress!(body, (err, buf) => (err ? rej(err) : res(buf)));
        });
      } else if (zstdFns.decompress) {
        raw = zstdFns.decompress(body);
      } else {
        throw createError(ErrorCode.CC4007, { path: "chunk", reason: "Zstd decompression unavailable in this Node runtime" });
      }
    } else {
      throw createError(ErrorCode.CC4007, { path: "chunk", reason: `Unsupported chunk compression codec: ${codec}` });
    }
    return validateDecodedChunk(raw, expectedRawLength);
  }
  return unpackRawChunk(stored);
}
