import type { Keyframe } from "../core/keyframes/types.js";
import type { MidiMessage } from "./message.js";
import { resolveMidiMapping, type MidiMapping } from "./map.js";
import type { MidiDeviceManager } from "./device.js";
import { recordDegradation } from "../errors/degradations.js";
import {
  loadMidiFile,
  parseMidiFile,
  type ParsedMidiEvent,
  type ParsedMidiFile,
} from "./parser.js";

export { loadMidiFile, parseMidiFile, type ParsedMidiEvent, type ParsedMidiFile };

export interface MidiTransportSync {
  getCurrentFrameTime(): number;
  getFps(): number;
}

const DRIFT_WARN_MS = 5;
const DRIFT_WINDOW_SECONDS = 10;
const DEFAULT_SYNC_FPS = 30;

function toMidiMessage(event: ParsedMidiEvent, port?: string): MidiMessage {
  return {
    type: event.type,
    channel: event.channel,
    note: event.note,
    velocity: event.velocity,
    controller: event.controller,
    value: event.value,
    port,
    timestamp: event.timeSeconds,
  };
}

export interface MidiKeyframeOptions {
  readonly triggerHoldSeconds?: number;
  readonly interpolation?: "linear" | "hold" | "step";
}

export function midiEventsToKeyframes(
  events: readonly ParsedMidiEvent[],
  mappings: readonly MidiMapping[],
  options: MidiKeyframeOptions = {},
): Readonly<Record<string, readonly Keyframe[]>> {
  const holdSeconds = Math.max(0.01, options.triggerHoldSeconds ?? 0.1);
  const result: Record<string, Keyframe[]> = {};
  const append = (target: string, keyframe: Keyframe): void => {
    const list = result[target] ?? [];
    list.push(keyframe);
    result[target] = list;
  };

  for (const event of events) {
    const message = toMidiMessage(event);
    const resolved = resolveMidiMapping(message, mappings);
    if (!resolved) continue;
    const interpolation = options.interpolation ?? (resolved.mode === "continuous" ? "linear" : "hold");
    if (resolved.mode === "trigger") {
      append(resolved.target, { at: event.timeSeconds, value: resolved.value, interpolation: "hold" });
      append(resolved.target, { at: event.timeSeconds + holdSeconds, value: 0, interpolation: "hold" });
    } else if (resolved.mode === "toggle" && message.type === "noteon") {
      append(resolved.target, { at: event.timeSeconds, value: 1, interpolation: "step" });
      append(resolved.target, { at: event.timeSeconds + holdSeconds, value: 0, interpolation: "step" });
    } else {
      append(resolved.target, { at: event.timeSeconds, value: resolved.value, interpolation });
    }
  }

  for (const target of Object.keys(result)) {
    result[target] = result[target]!.sort((left, right) => Number(left.at) - Number(right.at));
  }
  return result;
}

export class MidiPlayback {
  private readonly file: ParsedMidiFile;
  private readonly transport: MidiTransportSync | undefined;
  private cursor = 0;
  private syncCursor = 0;
  private driftAccumMs = 0;
  private driftWindowStart = -1;

  constructor(file: ParsedMidiFile, transport?: MidiTransportSync) {
    this.file = file;
    this.transport = transport;
  }

  get durationSeconds(): number {
    return this.file.durationSeconds;
  }

  get events(): readonly ParsedMidiEvent[] {
    return this.file.events;
  }

  reset(): void {
    this.cursor = 0;
    this.syncCursor = 0;
    this.driftAccumMs = 0;
    this.driftWindowStart = -1;
  }

  eventsUntil(timeSeconds: number): readonly ParsedMidiEvent[] {
    const emitted: ParsedMidiEvent[] = [];
    while (this.cursor < this.file.events.length) {
      const event = this.file.events[this.cursor]!;
      if (event.timeSeconds > timeSeconds) break;
      emitted.push(event);
      this.cursor += 1;
    }
    return emitted;
  }

  eventsBetween(startSeconds: number, endSeconds: number): readonly ParsedMidiEvent[] {
    return this.file.events.filter((event) => event.timeSeconds >= startSeconds && event.timeSeconds <= endSeconds);
  }

  /** Advance playback to frame time with 1-frame lookahead and drift tracking. */
  syncFrame(currentFrameTime?: number): readonly ParsedMidiEvent[] {
    if (!this.transport && currentFrameTime === undefined) return [];
    const fps = this.transport ? Math.max(1, this.transport.getFps()) : DEFAULT_SYNC_FPS;
    const raw = currentFrameTime ?? this.transport!.getCurrentFrameTime();
    const snapped = Math.round(raw * fps) / fps;
    const lookahead = 1 / fps;
    const emitted: ParsedMidiEvent[] = [];
    while (this.syncCursor < this.file.events.length) {
      const event = this.file.events[this.syncCursor]!;
      if (event.timeSeconds > snapped + lookahead) break;
      emitted.push(event);
      this.syncCursor += 1;
    }
    this.trackDrift(raw, snapped);
    return emitted;
  }

  private trackDrift(raw: number, snapped: number): void {
    if (this.driftWindowStart < 0) this.driftWindowStart = raw;
    if (Math.abs(raw - this.driftWindowStart) >= DRIFT_WINDOW_SECONDS) {
      if (this.driftAccumMs > DRIFT_WARN_MS) {
        recordDegradation({
          code: "CC5001",
          what: "MIDI transport drift",
          reason: `MIDI transport drift ${this.driftAccumMs.toFixed(2)}ms exceeded ${DRIFT_WARN_MS}ms over ${DRIFT_WINDOW_SECONDS}s`,
          instead: "snapped timestamp used",
        });
      }
      this.driftWindowStart = raw;
      this.driftAccumMs = 0;
    }
    this.driftAccumMs += Math.abs(raw - snapped) * 1000;
  }

  toKeyframes(
    mappings: readonly MidiMapping[],
    options: MidiKeyframeOptions = {},
  ): Readonly<Record<string, readonly Keyframe[]>> {
    return midiEventsToKeyframes(this.file.events, mappings, options);
  }

  dispatchToManager(
    manager: MidiDeviceManager,
    outputName: string,
    timeSeconds: number,
  ): readonly ParsedMidiEvent[] {
    const events = this.eventsUntil(timeSeconds);
    for (const event of events) {
      const status = event.type === "noteon"
        ? 0x90
        : event.type === "noteoff"
          ? 0x80
          : event.type === "cc"
            ? 0xb0
            : event.type === "pitchbend"
              ? 0xe0
              : 0xd0;
      const channel = Math.max(0, Math.min(15, event.channel - 1));
      const data1 = event.type === "cc"
        ? event.controller ?? 0
        : event.type === "pitchbend"
          ? ((event.value ?? 0) + 8192) & 0x7f
          : event.note ?? 0;
      const data2 = event.type === "pitchbend"
        ? (((event.value ?? 0) + 8192) >> 7) & 0x7f
        : event.type === "cc"
          ? event.value ?? 0
          : event.velocity ?? event.value ?? 0;
      manager.send(outputName, [status | channel, data1, data2]);
    }
    return events;
  }
}
