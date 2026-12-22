export const READ_ONLY_ALLOWLIST = [
  "hello",
  "ping",
  "status:request",
  "select",
  "view:set",
  "view:reset",
  "camera:orbit",
  "camera:zoom",
  "camera:pan",
  "camera:preset",
  "camera:reset",
  "play",
  "pause",
  "seek",
  "fps",
  "loop",
  "layer:visibility",
  "layer:solo",
  "layer:mute",
  "effects",
  "effects:mode",
  "seed",
  "audio:bus",
  "cadence:set",
  "onion:set",
  "preview:frame",
  "ir/get",
  "frame/request",
] as const;

export const DEV_STUDIO_ALLOWLIST = [
  ...READ_ONLY_ALLOWLIST,
  "ir/patch",
] as const;

export const DEV_ALLOWLIST = DEV_STUDIO_ALLOWLIST;

export type ClientMessageType = (typeof DEV_STUDIO_ALLOWLIST)[number];
export type ReadOnlyClientMessageType = (typeof READ_ONLY_ALLOWLIST)[number];

export const MODE_ALLOWLISTS: Readonly<Record<"dev" | "preview", readonly ClientMessageType[]>> = {
  dev: DEV_STUDIO_ALLOWLIST,
  preview: READ_ONLY_ALLOWLIST,
};

export const FORBIDDEN_CLIENT_TYPES = [
  "preview:layers",
  "layer:update",
  "layer:reorder",
  "clip:update",
  "clip:add",
  "clip:delete",
  "view:state",
  "render",
  "export",
  "persist",
] as const;

export interface ClientMessage {
  readonly type: ClientMessageType;
  readonly [field: string]: unknown;
}

type FieldKind = "string" | "number" | "array" | "boolean";

interface MessageSchema {
  readonly required: Readonly<Record<string, FieldKind>>;
  readonly optional?: Readonly<Record<string, FieldKind>>;
}

export const CLIENT_SCHEMAS: Readonly<Record<ClientMessageType, MessageSchema>> = {
  hello: { required: {}, optional: { version: "number" } },
  ping: { required: {}, optional: { timestamp: "number" } },
  "status:request": { required: {} },
  select: { required: { node: "string" } },
  "view:set": { required: { zoom: "number" } },
  "view:reset": { required: {} },
  "camera:orbit": { required: { theta: "number", phi: "number" }, optional: { interactive: "boolean" } },
  "camera:zoom": { required: { zoom: "number" }, optional: { interactive: "boolean" } },
  "camera:pan": { required: { x: "number", y: "number" } },
  "camera:preset": { required: { presetId: "string" } },
  "camera:reset": { required: {} },
  "ir/get": { required: {} },
  "ir/patch": { required: { patch: "array" } },
  "frame/request": { required: { frame: "number" }, optional: { scale: "number", interactive: "boolean", pass: "string", requestSeq: "number" } },
  "preview:frame": { required: { frame: "number" }, optional: { scale: "number", interactive: "boolean", pass: "string", requestSeq: "number" } },
  play: { required: {}, optional: { frame: "number", fps: "number", loop: "boolean" } },
  pause: { required: {}, optional: { frame: "number" } },
  seek: { required: { frame: "number" }, optional: { interactive: "boolean", pass: "string", scale: "number" } },
  fps: { required: { fps: "number" } },
  loop: { required: { loop: "boolean" } },
  "layer:visibility": { required: { targetId: "string", visible: "boolean" }, optional: { targetKind: "string" } },
  "layer:solo": { required: { targetId: "string", solo: "boolean" }, optional: { targetKind: "string" } },
  "layer:mute": { required: { targetId: "string", muted: "boolean" }, optional: { targetKind: "string" } },
  "effects": { required: { mode: "string" } },
  "effects:mode": { required: { mode: "string" } },
  "seed": { required: {}, optional: { seed: "number", delta: "number", interactive: "boolean" } },
  "audio:bus": { required: { bus: "string" }, optional: { gain: "number", volume: "number", muted: "boolean", solo: "boolean" } },
  "cadence:set": { required: { cadence: "number" } },
  "onion:set": { required: { enabled: "boolean" }, optional: { prevFrames: "number", nextFrames: "number", opacity: "number" } },
};

export type ServerMessageType =
  | "welcome"
  | "validation"
  | "progress"
  | "error"
  | "error:overlay"
  | "error:cleared"
  | "plugin:reloaded"
  | "hmr:rebuilding"
  | "hmr:recycled"
  | "pong"
  | "status"
  | "frame"
  | "audio:info"
  | "transport:state"
  | "layers:state"
  | "effects:ack"
  | "export:progress"
  | "export:done"
  | "export:error"
  | "preview:unavailable"
  | "view:ack"
  | "update"
  | "warning"
  | "ir:state"
  | "ir:patched"
  | "ir:saved"
  | "theme:update";

export const SERVER_REQUIRED: Readonly<Record<ServerMessageType, readonly string[]>> = {
  welcome: ["version", "nodes"],
  validation: ["version", "report"],
  progress: ["current", "total"],
  error: ["message"],
  "error:overlay": ["version", "code", "message"],
  "error:cleared": ["version"],
  "plugin:reloaded": ["pluginId"],
  "hmr:rebuilding": ["version"],
  "hmr:recycled": ["version", "swapCount"],
  pong: ["version", "timestamp"],
  status: ["version", "ready", "cachedFrames", "scale", "reducedEffects"],
  frame: ["version", "node", "frame", "generation", "camera", "scale", "width", "height", "cached"],
  "audio:info": ["version", "node", "audioUrl"],
  "transport:state": ["version", "playing", "frame", "fps", "loop"],
  "layers:state": ["version", "hiddenTrackIds", "soloTrackIds", "hiddenClipIds", "mutedTrackIds"],
  "effects:ack": ["version", "mode"],
  "export:progress": ["version", "jobId", "current", "total"],
  "export:done": ["version", "jobId", "outputPath"],
  "export:error": ["version", "jobId", "code", "message"],
  "preview:unavailable": ["version", "node", "kind", "reason"],
  "view:ack": ["version", "state"],
  update: ["node", "url", "at"],
  warning: ["message"],
  "ir:state": ["version", "hash"],
  "ir:patched": ["version", "hash"],
  "ir:saved": ["version", "path"],
  "theme:update": ["version", "files"],
};

export function matchesFieldKind(value: unknown, kind: FieldKind): boolean {
  if (kind === "string") return typeof value === "string" && value.length > 0;
  if (kind === "array") return Array.isArray(value);
  if (kind === "boolean") return typeof value === "boolean";
  return typeof value === "number" && Number.isFinite(value);
}
