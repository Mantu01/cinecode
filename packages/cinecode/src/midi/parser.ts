import { readFile } from "node:fs/promises";
import type { MidiMessageType } from "./message.js";
import { createError, ErrorCode } from "../errors/index.js";

export interface ParsedMidiEvent {
  readonly tick: number;
  readonly timeSeconds: number;
  readonly type: MidiMessageType;
  readonly channel: number;
  readonly note?: number;
  readonly velocity?: number;
  readonly controller?: number;
  readonly value?: number;
}

export interface ParsedMidiFile {
  readonly format: number;
  readonly ticksPerQuarter: number;
  readonly durationSeconds: number;
  readonly initialTempoBpm: number;
  readonly events: readonly ParsedMidiEvent[];
}

class MidiReader {
  private offset = 0;
  private readonly buffer: Buffer;

  constructor(buffer: Buffer) {
    this.buffer = buffer;
  }

  get remaining(): number {
    return this.buffer.length - this.offset;
  }

  readUInt8(): number {
    const value = this.buffer[this.offset] ?? 0;
    this.offset += 1;
    return value;
  }

  readUInt16(): number {
    return (this.readUInt8() << 8) | this.readUInt8();
  }

  readUInt32(): number {
    return ((this.readUInt8() << 24) | (this.readUInt8() << 16) | (this.readUInt8() << 8) | this.readUInt8()) >>> 0;
  }

  readString(length: number): string {
    const value = this.buffer.toString("latin1", this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  skip(length: number): void {
    this.offset += length;
  }

  readVariableLength(): number {
    let value = 0;
    for (let index = 0; index < 4; index += 1) {
      const byte = this.readUInt8();
      value = (value << 7) | (byte & 0x7f);
      if ((byte & 0x80) === 0) break;
    }
    return value;
  }

  get position(): number {
    return this.offset;
  }

  set position(value: number) {
    this.offset = value;
  }
}

interface RawEvent {
  readonly tick: number;
  readonly type: MidiMessageType;
  readonly channel: number;
  readonly data1: number;
  readonly data2: number;
}

interface TempoChange {
  readonly tick: number;
  readonly microsecondsPerQuarter: number;
}

export function parseMidiFile(source: Buffer | Uint8Array): ParsedMidiFile {
  const buffer = Buffer.isBuffer(source) ? source : Buffer.from(source);
  const reader = new MidiReader(buffer);
  if (reader.readString(4) !== "MThd") throw createError(ErrorCode.CC5501, { path: "MIDI file" });
  const headerLength = reader.readUInt32();
  const headerEnd = reader.position + headerLength;
  const format = reader.readUInt16();
  const trackCount = reader.readUInt16();
  const division = reader.readUInt16();
  reader.position = headerEnd;

  const ticksPerQuarter = division & 0x8000 ? 960 : Math.max(1, division);
  const rawEvents: RawEvent[] = [];
  const tempoChanges: TempoChange[] = [];
  let trackIndex = 0;

  while (reader.remaining >= 8 && trackIndex < trackCount) {
    const chunkType = reader.readString(4);
    const chunkLength = reader.readUInt32();
    const chunkEnd = reader.position + chunkLength;
    trackIndex += 1;
    if (chunkType !== "MTrk") {
      reader.position = chunkEnd;
      continue;
    }

    let tick = 0;
    let runningStatus = 0;
    while (reader.position < chunkEnd) {
      tick += reader.readVariableLength();
      const statusByte = buffer[reader.position] ?? 0;
      if (statusByte === 0xff) {
        reader.readUInt8();
        const metaType = reader.readUInt8();
        const length = reader.readVariableLength();
        if (metaType === 0x51 && length === 3) {
          const microsecondsPerQuarter = (reader.readUInt8() << 16) | (reader.readUInt8() << 8) | reader.readUInt8();
          tempoChanges.push({ tick, microsecondsPerQuarter });
        } else if (metaType === 0x2f) {
          reader.skip(length);
          break;
        } else {
          reader.skip(length);
        }
        continue;
      }
      if (statusByte === 0xf0 || statusByte === 0xf7) {
        reader.readUInt8();
        const length = reader.readVariableLength();
        reader.skip(length);
        continue;
      }

      let status = statusByte;
      if (status & 0x80) {
        reader.readUInt8();
        runningStatus = status;
      } else {
        status = runningStatus;
      }
      if (status === 0) continue;

      const command = status & 0xf0;
      const channel = (status & 0x0f) + 1;
      const data1 = reader.readUInt8();
      const needsSecondByte = command !== 0xc0 && command !== 0xd0;
      const data2 = needsSecondByte ? reader.readUInt8() : 0;

      switch (command) {
        case 0x80:
          rawEvents.push({ tick, type: "noteoff", channel, data1, data2 });
          break;
        case 0x90:
          rawEvents.push({ tick, type: data2 === 0 ? "noteoff" : "noteon", channel, data1, data2 });
          break;
        case 0xa0:
          rawEvents.push({ tick, type: "aftertouch", channel, data1, data2 });
          break;
        case 0xb0:
          rawEvents.push({ tick, type: "cc", channel, data1, data2 });
          break;
        case 0xd0:
          rawEvents.push({ tick, type: "aftertouch", channel, data1, data2: data1 });
          break;
        case 0xe0: {
          const value = ((data2 << 7) | data1) - 8192;
          rawEvents.push({ tick, type: "pitchbend", channel, data1: value & 0x7f, data2: value });
          break;
        }
        default:
          break;
      }
    }
    reader.position = chunkEnd;
  }

  tempoChanges.sort((left, right) => left.tick - right.tick);
  const defaultTempo = 500000;
  const initialTempo = tempoChanges.find((change) => change.tick === 0)?.microsecondsPerQuarter ?? defaultTempo;

  const tickToSeconds = (tick: number): number => {
    let seconds = 0;
    let previousTick = 0;
    let tempo = defaultTempo;
    for (const change of tempoChanges) {
      if (change.tick >= tick) break;
      seconds += ((change.tick - previousTick) / ticksPerQuarter) * (tempo / 1_000_000);
      previousTick = change.tick;
      tempo = change.microsecondsPerQuarter;
    }
    seconds += ((tick - previousTick) / ticksPerQuarter) * (tempo / 1_000_000);
    return seconds;
  };

  const events: ParsedMidiEvent[] = rawEvents
    .sort((left, right) => left.tick - right.tick)
    .map((event) => ({
      tick: event.tick,
      timeSeconds: tickToSeconds(event.tick),
      type: event.type,
      channel: event.channel,
      note: event.type === "cc" ? undefined : event.type === "pitchbend" ? undefined : event.data1,
      velocity: event.type === "noteon" || event.type === "noteoff" ? event.data2 : undefined,
      controller: event.type === "cc" ? event.data1 : undefined,
      value: event.type === "pitchbend" ? event.data2 : event.type === "cc" ? event.data2 : event.type === "aftertouch" ? event.data2 : undefined,
    }));

  const durationSeconds = events.reduce((maximum, event) => Math.max(maximum, event.timeSeconds), 0);
  return {
    format,
    ticksPerQuarter,
    durationSeconds,
    initialTempoBpm: 60_000_000 / initialTempo,
    events,
  };
}

export async function loadMidiFile(path: string): Promise<ParsedMidiFile> {
  return parseMidiFile(await readFile(path));
}
