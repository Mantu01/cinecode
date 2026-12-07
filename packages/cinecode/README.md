# cinecode

Code-first video and animation rendering framework for Node.js (`>=22.18.0`). Describe timelines, shapes, text, effects, audio, and transitions in TypeScript, then render deterministically to MP4, WebM, ProRes, GIF, APNG, or PDF.

## Install

```bash
npm install cinecode
```

## Five-line example

```ts
import { compose, solid, text } from "cinecode";

export default compose({ name: "hello", size: "1080p", fps: 30 }, [
  solid("#0f172a").for("3s"),
  text("Hello, Cinecode", { fontSize: 72, color: "#f8fafc" }).for("3s"),
]);
```

Render a still or video with the CLI:

```bash
npx cinecode still --file main.ts --frame 0 --out still.png
npx cinecode render --file main.ts --out output/hello.mp4
```

## Requirements & Links

- **Runtime**: Node.js `>=22.18.0` (native ESM and TypeScript type stripping). Older Node versions exit with code `78`.
- **Privacy**: No telemetry; no data leaves your machine except the two explicit network actions (`upgrade --confirm` and `media download --confirm` / `--allow-network`).
- **Docs**: [Getting Started](../../docs/getting-started.md) · [Command Reference](../../docs/command-reference.md) · [Stability & Support Policy](../../docs/stability.md) · [Error Codes](../../docs/error-codes.md)
