---
id: reference-api-stickers
title: cinecode/stickers
description: API exports for cinecode/stickers.
kind: reference
contract:
  type: api
  target: ./stickers
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/stickers`

Import from `cinecode/stickers` (6 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `detectEmojiFont` | function | `(): string` |
| `drawSticker` | function | `(ctx: SKRSContext2D, emoji: string, x: number, y: number,...` |
| `EMOJI_FONT_CANDIDATES` | const | `readonly string[]` |
| `emojiTextStyle` | function | `(size: number, fontFamily?: string): TextStyle` |
| `measureSticker` | function | `(emoji: string, size: number, fontFamily?: string): Stick...` |
| `StickerMeasure` | interface | `StickerMeasure` |
<!-- GENERATED:END -->
