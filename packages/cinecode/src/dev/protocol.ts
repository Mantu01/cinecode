import { createError, ErrorCode } from "../errors/index.js";
import {
  CLIENT_SCHEMAS,
  DEV_STUDIO_ALLOWLIST,
  FORBIDDEN_CLIENT_TYPES,
  matchesFieldKind,
  MODE_ALLOWLISTS,
  READ_ONLY_ALLOWLIST,
  SERVER_REQUIRED,
  type ClientMessage,
  type ClientMessageType,
  type ServerMessageType,
} from "./protocol-schemas.js";

export * from "./protocol-schemas.js";

// Versioned preview protocol definitions and binary frame transport
export const PROTOCOL_VERSION = 1;
export const PROTOCOL_ERROR = "CC1014";
export const PROTOCOL_READ_ONLY = "CC1014";

export const FRAME_MAGIC = Buffer.from([0x43, 0x43, 0x46, 0x52]); // "CCFR"
export const FRAME_HEADER_SIZE = 20;

export const FRAME_FORMAT_PNG = 0x01;
export const FRAME_FORMAT_JPEG = 0x02;
export const FRAME_FORMAT_RAW = 0x03;
export const FRAME_FORMAT_WEBP = 0x04;

export const FRAME_PASS_FINAL = 0x00;
export const FRAME_PASS_DRAFT = 0x01;

export type FramePass = "draft" | "final";

export interface EncodeFrameOptions {
  readonly pass?: FramePass;
  readonly requestSeq?: number;
}

export interface DecodedFrame {
  readonly magic: string;
  readonly frameIndex: number;
  readonly width: number;
  readonly height: number;
  readonly format: number;
  readonly pass: FramePass;
  readonly requestSeqLo: number;
  readonly payload: Buffer;
}

export function encodeFrameBinary(
  frameIndex: number,
  width: number,
  height: number,
  format: number,
  payload: Buffer,
  options: EncodeFrameOptions = {},
): Buffer {
  const header = Buffer.alloc(FRAME_HEADER_SIZE);
  header.set(FRAME_MAGIC, 0);
  header.writeUInt32BE(frameIndex, 4);
  header.writeUInt32BE(width, 8);
  header.writeUInt32BE(height, 12);
  header.writeUInt8(format, 16);
  header.writeUInt8(options.pass === "draft" ? FRAME_PASS_DRAFT : FRAME_PASS_FINAL, 17);
  header.writeUInt16BE((options.requestSeq ?? 0) & 0xffff, 18);
  return Buffer.concat([header, payload]);
}

export function decodeFrameBinary(buffer: Buffer): DecodedFrame {
  if (buffer.length < FRAME_HEADER_SIZE) {
    throw createError(ErrorCode.CC1014, {
      kind: "preview frame header",
      name: `Buffer smaller than header size (${buffer.length} < ${FRAME_HEADER_SIZE})`,
      available: `${FRAME_HEADER_SIZE}+ bytes`,
    });
  }
  const magic = buffer.subarray(0, 4).toString("ascii");
  if (magic !== "CCFR") {
    throw createError(ErrorCode.CC1014, {
      kind: "frame magic",
      name: magic,
      available: "CCFR",
    });
  }
  const frameIndex = buffer.readUInt32BE(4);
  const width = buffer.readUInt32BE(8);
  const height = buffer.readUInt32BE(12);
  const format = buffer.readUInt8(16);
  const pass: FramePass = buffer.readUInt8(17) === FRAME_PASS_DRAFT ? "draft" : "final";
  const requestSeqLo = buffer.readUInt16BE(18);
  const payload = buffer.subarray(FRAME_HEADER_SIZE);
  return { magic, frameIndex, width, height, format, pass, requestSeqLo, payload };
}

export type ClientMessageResult =
  | { readonly ok: true; readonly message: ClientMessage }
  | { readonly ok: false; readonly code: string; readonly type: string; readonly message: string };

export function parseClientMessage(
  value: unknown,
  mode: "dev" | "preview" = "preview",
): ClientMessageResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, code: PROTOCOL_ERROR, type: "", message: "Malformed payload: expected a JSON object." };
  }
  const record = value as Record<string, unknown>;
  const type = record.type;
  if (typeof type !== "string" || type.length === 0) {
    return { ok: false, code: PROTOCOL_ERROR, type: "", message: "Malformed payload: missing message type." };
  }

  const allowlist = MODE_ALLOWLISTS[mode];
  if (mode === "preview") {
    if ((FORBIDDEN_CLIENT_TYPES as readonly string[]).includes(type) ||
      (!(READ_ONLY_ALLOWLIST as readonly string[]).includes(type) && (DEV_STUDIO_ALLOWLIST as readonly string[]).includes(type))) {
      return {
        ok: false,
        code: PROTOCOL_READ_ONLY,
        type,
        message: `Read-only preview rejects '${type}': file writes, IR edits, and disk exports are forbidden.`,
      };
    }
  }
  if (!(allowlist as readonly string[]).includes(type)) {
    if ((FORBIDDEN_CLIENT_TYPES as readonly string[]).includes(type)) {
      return {
        ok: false,
        code: PROTOCOL_ERROR,
        type,
        message: `Unsupported client message type '${type}'.`,
      };
    }
    return { ok: false, code: PROTOCOL_ERROR, type, message: `Unknown message type '${type}'.` };
  }

  const messageType = type as ClientMessageType;
  const schema = CLIENT_SCHEMAS[messageType];
  const allowed = new Set(["type", ...Object.keys(schema.required), ...Object.keys(schema.optional ?? {})]);
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      return { ok: false, code: PROTOCOL_ERROR, type, message: `Unknown field '${key}' on '${type}'.` };
    }
  }
  for (const [field, kind] of Object.entries(schema.required)) {
    if (!matchesFieldKind(record[field], kind)) {
      return { ok: false, code: PROTOCOL_ERROR, type, message: `Malformed payload: '${field}' must be a finite ${kind}.` };
    }
  }
  for (const [field, kind] of Object.entries(schema.optional ?? {})) {
    if (record[field] !== undefined && !matchesFieldKind(record[field], kind)) {
      return { ok: false, code: PROTOCOL_ERROR, type, message: `Malformed payload: '${field}' must be a finite ${kind}.` };
    }
  }
  return { ok: true, message: record as ClientMessage };
}

export interface PreviewCameraWire {
  readonly orbit?: { readonly theta: number; readonly phi: number };
  readonly pan?: { readonly x: number; readonly y: number };
  readonly zoom?: number;
  readonly presetId?: string;
}

export interface ServerStatusMessage {
  readonly type: "status";
  readonly version: number;
  readonly ready: boolean;
  readonly cachedFrames: number;
  readonly scale: number;
  readonly reducedEffects: boolean;
  readonly effectsMode?: "auto" | "full" | "fast" | "off";
  readonly playing?: boolean;
  readonly fps?: number;
  readonly loop?: boolean;
}

export interface ServerFrameMessage {
  readonly type: "frame";
  readonly version: number;
  readonly node: string;
  readonly frame: number;
  readonly generation: number;
  readonly camera: PreviewCameraWire | null;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly cached: boolean;
  readonly pass?: FramePass;
  readonly requestSeq?: number;
  readonly serverSeq?: number;
  readonly effectsMode?: "auto" | "full" | "fast" | "off";
  readonly format?: "png" | "jpeg" | "webp" | "raw";
  readonly renderTimeMs?: number;
  readonly profile?: import("../renderer/profiler.js").FrameRenderProfile;
}

export interface ServerUnavailableMessage {
  readonly type: "preview:unavailable";
  readonly version: number;
  readonly node: string;
  readonly kind: string;
  readonly reason: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export function validateServerMessage(value: unknown): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return ["server message must be an object"];
  const record = value as Record<string, unknown>;
  const type = record.type;
  if (typeof type !== "string" || !(type in SERVER_REQUIRED)) return [`unknown server message type '${String(type)}'`];
  return SERVER_REQUIRED[type as ServerMessageType]
    .filter((field) => record[field] === undefined)
    .map((field) => `${type} is missing '${field}'`);
}
