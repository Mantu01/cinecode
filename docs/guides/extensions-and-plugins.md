---
id: guides-extensions-and-plugins
title: "Extensions & Plugins"
description: Authoring project-scoped effects, transitions, and lifecycle plugins with isolation boundaries.
kind: guide
contract:
  type: guide
  target: extensions-and-plugins
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - architecture/four-roots-and-isolation.md
  - reference/cli/plugin.md
  - reference/api/plugin.md
---

# Extensions & Plugins

Plugins extend Cinecode with custom visual effects, transitions, audio processors, and CLI commands while strictly honoring per-project isolation.

## Per-Project Plugin Resolution

Cinecode never scans global or ancestor directories above your project root:

- **Local Discovery:** Only plugins declared in `cinecode.config.ts` (`plugins`), project `package.json` dependencies, or `./plugins/` / `src/plugins/` inside the project root can load.
- **Hot Reloading:** When `cinecode dev` modifies a local plugin file, the plugin reloads cleanly in-process and triggers affected frame re-renders.
- **Scaffolding:** Generate a starter plugin with `cinecode plugin init my-fx --type effect`.

```ts
import { defineEffect, definePlugin, PLUGIN_API_VERSION } from "cinecode";

const vignettePulse = defineEffect({
  name: "vignette-pulse",
  params: { strength: { default: 0.4, type: "number" } },
  process(input, params) {
    const strength = Number(params.strength ?? 0.4);
    input.ctx.save();
    input.ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.9, Math.max(0, strength * 0.2))})`;
    input.ctx.fillRect(0, 0, input.width, input.height);
    input.ctx.restore();
  },
});

export default definePlugin({
  manifest: {
    name: "vignette-pulse",
    version: "1.0.0",
    kind: "effect",
    apiVersion: `^${PLUGIN_API_VERSION}`,
  },
  hooks: {
    beforeRender: () => void vignettePulse,
  },
});
```

## Security & Compatibility Checks

- `pluginAllowlist` restricts which plugin IDs may activate.
- API major version mismatches reject cleanly with [`CC8001`](../messages/cc8001.md) or [`CC8004`](../messages/cc8004.md).
- Inspect active plugin hashes via `cinecode plugin list --verify`.
