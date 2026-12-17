import { ErrorCode, FIX_HINTS } from "../errors/index.js";
import { parseDurationInput, parseTimeInput } from "../core/time-input.js";
import { AirDocumentSchema, type AirDocument, type AirNode } from "./schema.js";

export interface AirParseError {
  readonly code: ErrorCode;
  readonly pointer: string;
  readonly reason: string;
  readonly fixHint: string;
}

export type ParseAirResult =
  | { readonly ok: true; readonly air: AirDocument }
  | { readonly ok: false; readonly errors: readonly AirParseError[] };

function toJsonPointer(path: readonly PropertyKey[]): string {
  if (path.length === 0) return "/";
  return "/" + path.map((seg) => String(seg).replace(/~/g, "~0").replace(/\//g, "~1")).join("/");
}

function validateTimeFields(air: AirDocument): AirParseError[] {
  const errors: AirParseError[] = [];
  const check = (val: unknown, pointer: string, positiveOnly: boolean): void => {
    if (typeof val !== "string") return;
    const parsed = positiveOnly ? parseDurationInput(val, air.fps) : parseTimeInput(val, air.fps);
    if (!parsed.ok) {
      errors.push({
        code: ErrorCode.CC1301,
        pointer,
        reason: `invalid time value "${val}"`,
        fixHint: FIX_HINTS[ErrorCode.CC1301],
      });
    }
  };
  check(air.duration, "/duration", true);
  check(air.defaultDuration, "/defaultDuration", true);
  check(air.minTextDuration, "/minTextDuration", false);
  air.tracks.forEach((track, ti) => {
    const checkNode = (node: AirNode, basePtr: string): void => {
      if (node.type === "transition") {
        check(node.for, `${basePtr}/for`, true);
        check(node.duration, `${basePtr}/duration`, true);
        return;
      }
      check(node.at, `${basePtr}/at`, false);
      check(node.for, `${basePtr}/for`, true);
      check(node.start, `${basePtr}/start`, false);
      check(node.duration, `${basePtr}/duration`, true);
      if (node.transitionIn) check(node.transitionIn.duration, `${basePtr}/transitionIn/duration`, true);
      if (node.transitionOut) check(node.transitionOut.duration, `${basePtr}/transitionOut/duration`, true);
      if ("stagger" in node) check(node.stagger, `${basePtr}/stagger`, false);
      if (node.type === "audio") {
        check(node.offset, `${basePtr}/offset`, false);
        check(node.fadeIn, `${basePtr}/fadeIn`, false);
        check(node.fadeOut, `${basePtr}/fadeOut`, false);
      }
      if (node.keyframes) {
        for (const [prop, trackKfs] of Object.entries(node.keyframes)) {
          trackKfs.forEach((kf, ki) => check(kf.at, `${basePtr}/keyframes/${prop}/${ki}/at`, false));
        }
      }
      if ("children" in node && Array.isArray(node.children)) {
        node.children.forEach((child, ci) => checkNode(child, `${basePtr}/children/${ci}`));
      }
    };
    track.clips.forEach((clip, ci) => checkNode(clip, `/tracks/${ti}/clips/${ci}`));
  });
  return errors;
}

export function parseAir(input: unknown): ParseAirResult {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return {
      ok: false,
      errors: [{
        code: ErrorCode.CC1301,
        pointer: "/",
        reason: "AIR document must be a JSON object",
        fixHint: FIX_HINTS[ErrorCode.CC1301],
      }],
    };
  }

  const record = input as Record<string, unknown>;
  if ("ir" in record && record.ir !== "1") {
    return {
      ok: false,
      errors: [{
        code: ErrorCode.CC1302,
        pointer: "/ir",
        reason: `unsupported AIR version ${JSON.stringify(record.ir)}`,
        fixHint: FIX_HINTS[ErrorCode.CC1302],
      }],
    };
  }

  const parsed = AirDocumentSchema.safeParse(input);
  if (!parsed.success) {
    const errors: AirParseError[] = parsed.error.issues.map((issue) => {
      const pointer = toJsonPointer(issue.path);
      if (issue.path.length === 1 && issue.path[0] === "ir") {
        return {
          code: ErrorCode.CC1302,
          pointer,
          reason: issue.message,
          fixHint: FIX_HINTS[ErrorCode.CC1302],
        };
      }
      if (issue.code === "unrecognized_keys") {
        return {
          code: ErrorCode.CC1303,
          pointer,
          reason: issue.message,
          fixHint: FIX_HINTS[ErrorCode.CC1303],
        };
      }
      return {
        code: ErrorCode.CC1301,
        pointer,
        reason: issue.message,
        fixHint: FIX_HINTS[ErrorCode.CC1301],
      };
    });
    return { ok: false, errors };
  }

  const timeErrors = validateTimeFields(parsed.data);
  if (timeErrors.length > 0) {
    return { ok: false, errors: timeErrors };
  }

  return { ok: true, air: parsed.data };
}
