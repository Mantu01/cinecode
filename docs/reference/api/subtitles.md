---
id: reference-api-subtitles
title: cinecode/subtitles
description: API exports for cinecode/subtitles.
kind: reference
contract:
  type: api
  target: ./subtitles
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/subtitles`

Import from `cinecode/subtitles` (20 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `assColorToCss` | function | `(value: string): string \| undefined` |
| `clearSubtitleCache` | function | `(): void` |
| `computeSubtitleDisplay` | function | `(entry: SubtitleEntry, currentTime: number, charReveal?: ...` |
| `detectSubtitleFormat` | function | `(filePath: string): SubtitleFormat` |
| `getSubtitleData` | function | `(filePath: string): Promise<SubtitleCacheData>` |
| `getSubtitleEntries` | function | `(filePath: string): Promise<SubtitleEntry[]>` |
| `isSubtitleCached` | function | `(filePath: string): boolean` |
| `loadSubtitles` | function | `(filePath: string): Promise<SubtitleEntry[]>` |
| `parseAss` | function | `(text: string): SubtitleEntry[]` |
| `parseSrt` | function | `(text: string): SubtitleEntry[]` |
| `parseSubtitleText` | function | `(text: string, format: SubtitleFormat): SubtitleEntry[]` |
| `parseVtt` | function | `(text: string): SubtitleEntry[]` |
| `parseVttCueStyles` | function | `(raw: string): SubtitleCueStyle \| undefined` |
| `renderSubtitle` | function | `(ctx: SKRSContext2D, entry: SubtitleEntry, bounds: { read...` |
| `renderSubtitles` | function | `(ctx: SKRSContext2D, clips: readonly SubtitleClip[], time...` |
| `resolveClipSubtitleData` | function | `(clip: Pick<SubtitleClip, "src" \| "text">, inlineDuration...` |
| `resolveSubtitleFilePath` | function | `(clip: Pick<SubtitleClip, "src" \| "text">): string \| unde...` |
| `SubtitleCacheData` | interface | `SubtitleCacheData` |
| `SubtitleCueStyle` | interface | `SubtitleCueStyle` |
| `SubtitleDisplayState` | interface | `SubtitleDisplayState` |
| `SubtitleEntry` | interface | `SubtitleEntry` |
| `SubtitleFormat` | type | `SubtitleFormat` |
| `subtitleRenderStyle` | function | `(clip: SubtitleClip, cueStyle: SubtitleCueStyle \| undefin...` |
| `SubtitleRenderStyle` | interface | `SubtitleRenderStyle` |
<!-- GENERATED:END -->
