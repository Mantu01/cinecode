---
id: reference-api-midi
title: cinecode/midi
description: API exports for cinecode/midi.
kind: reference
contract:
  type: api
  target: ./midi
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/midi`

Import from `cinecode/midi` (28 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `applyMidiUpdate` | function | `(target: Record<string, unknown>, path: string, value: nu...` |
| `DEFAULT_MIDI_MAPPINGS` | const | `readonly MidiMapping[]` |
| `encodeMidiFile` | function | `(session: MidiRecordingSession): Buffer` |
| `loadMidiFile` | function | `(path: string): Promise<ParsedMidiFile>` |
| `MidiAnimationEngine` | class | `typeof MidiAnimationEngine` |
| `MidiAnimationOptions` | interface | `MidiAnimationOptions` |
| `MidiDeviceManager` | class | `typeof MidiDeviceManager` |
| `MidiEventHandler` | type | `MidiEventHandler` |
| `midiEventsToKeyframes` | function | `(events: readonly ParsedMidiEvent[], mappings: readonly M...` |
| `MidiInputInfo` | interface | `MidiInputInfo` |
| `MidiKeyframeOptions` | interface | `MidiKeyframeOptions` |
| `MidiMapping` | interface | `MidiMapping` |
| `MidiMappingMode` | type | `MidiMappingMode` |
| `MidiMessage` | interface | `MidiMessage` |
| `MidiMessageType` | type | `MidiMessageType` |
| `MidiPlayback` | class | `typeof MidiPlayback` |
| `MidiRecorder` | class | `typeof MidiRecorder` |
| `MidiRecorderOptions` | interface | `MidiRecorderOptions` |
| `MidiRecordingSession` | interface | `MidiRecordingSession` |
| `MidiTransportSync` | interface | `MidiTransportSync` |
| `ParsedMidiEvent` | interface | `ParsedMidiEvent` |
| `ParsedMidiFile` | interface | `ParsedMidiFile` |
| `parseMidiBytes` | function | `(bytes: readonly number[], port?: string): MidiMessage \| ...` |
| `parseMidiFile` | function | `(source: Buffer \| Uint8Array): ParsedMidiFile` |
| `RecordedMidiEvent` | interface | `RecordedMidiEvent` |
| `ResolvedMidiValue` | interface | `ResolvedMidiValue` |
| `resolveMidiMapping` | function | `(message: MidiMessage, mappings: readonly MidiMapping[]):...` |
| `saveMidiFile` | function | `(path: string, session: MidiRecordingSession): Promise<void>` |
<!-- GENERATED:END -->
