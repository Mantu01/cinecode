import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(path.join(repoRoot, "package.json"));
const ts = require("typescript");

// Fallback semantic ownership when config keys are read via section spreads, schema validation, or inheritance.
const SEMANTIC_CONSUMERS = {
  $schema: { files: ["src/config/zod-schema.ts"], effect: "IDE JSON Schema pointer validated by CinecodeConfigInputSchema" },
  extends: { files: ["src/config/inherit.ts"], effect: "Base config inheritance chain resolved before normalization" },
  schemaVersion: { files: ["src/config/schema.ts", "src/config/migration/engine.ts"], effect: "Selects v1-to-v2 auto-migration or schema mismatch CC1004" },
  "project.unsafeAllowExternalPaths": { files: ["src/binary/resolver.ts", "src/cli/commands/plugin.ts"], effect: "Permits external binary or plugin paths outside project root" },
  "video.lang": { files: ["src/config/normalize.ts", "src/manifest/assembly.ts"], effect: "Default BCP-47 composition language tag propagated to manifests" },
  "images.defaultFormat": { files: ["src/core/quality.ts", "src/config/normalize.ts"], effect: "Default still output image format when not explicitly overridden" },
  "images.quality": { files: ["src/core/quality.ts", "src/config/normalize.ts"], effect: "Default quality level (1-100) for lossy still exports" },
  "images.scaleFactor": { files: ["src/core/quality.ts", "src/manifest/assembly.ts"], effect: "Raster resolution multiplier for still output rendering" },
  "dev.maxHmrRevisions": { files: ["src/dev/hmr/engine.ts", "src/cli/pipeline/preview-host.ts"], effect: "Maximum hot-module reload revisions retained per composition" },
  "dev.memoryBudgetMb": { files: ["src/dev/hmr/engine.ts", "src/dev/server.ts", "src/cli/pipeline/preview-host.ts"], effect: "Memory ceiling in MiB enforced for dev preview worker caches" },
  mediaLimits: { files: ["src/config/normalize.ts", "src/media/limits.ts"], effect: "Safety ceilings enforced before raster, SVG, and media decoding" },
  "mediaLimits.maxImagePixels": { files: ["src/media/limits.ts", "src/config/normalize.ts"], effect: "Rejects raster images exceeding pixel ceiling with CC2003" },
  "mediaLimits.maxSvgBytes": { files: ["src/media/limits.ts", "src/svg/parser.ts"], effect: "Rejects SVG inputs exceeding byte limit with CC2003" },
  "mediaLimits.maxSvgNodes": { files: ["src/media/limits.ts", "src/svg/parser.ts"], effect: "Rejects SVG trees exceeding DOM node limit with CC2003" },
  "mediaLimits.decodeTimeoutMs": { files: ["src/media/limits.ts", "src/config/normalize.ts"], effect: "Bounds FFmpeg probe/decode operations before timing out" },
  "cloudMedia[].name": { files: ["src/cli/commands/media.ts", "src/cli/pipeline/media-download.ts", "src/media/media-index.ts"], effect: "Logical asset identifier inside cloudMedia declarations" },
  "cloudMedia[].url": { files: ["src/cli/commands/media.ts", "src/cli/pipeline/media-download.ts", "src/media/resolver.ts"], effect: "HTTPS download source URL gated behind explicit --confirm" },
  "cloudMedia[].sha256": { files: ["src/cli/commands/media.ts", "src/cli/pipeline/media-download.ts"], effect: "Expected SHA-256 digest verified after remote media fetch" },
  "render.fps": { files: ["src/cli/resolve/precedence.ts", "src/config/normalize.ts", "src/pipeline/pipeline-prep.ts"], effect: "Target output framerate resolved across CLI, config, and timeline" },
  "render.resolution": { files: ["src/cli/resolve/precedence.ts", "src/config/normalize.ts", "src/cli/registry/commands-product-author.ts"], effect: "Named output resolution preset (1080p, 4k, shorts, etc.)" },
  "render.memoryBudget": { files: ["src/config/normalize.ts", "src/config/defaults.ts"], effect: "Parsed via parseMemoryBudgetMb into render.memoryBudgetMb" },
  "render.frameErrorPolicy": { files: ["src/pipeline/frame-policy.ts", "src/pipeline/frame-batch.ts", "src/cli/resolve/precedence-aux.ts"], effect: "Controls fail, skip, or retry behavior on per-frame worker errors" },
  "render.planner": { files: ["src/renderer/render-plan.ts", "src/renderer/engine.ts", "src/pipeline/resource-planner.ts"], effect: "Enables static/active layer render planning before frame compositing" },
  "render.motionBlur": { files: ["src/renderer/motion-blur.ts", "src/renderer/engine.ts", "src/pipeline/frame-worker.ts"], effect: "Configures multi-sample shutter motion blur across animated clips" },
  "render.motionBlur.shutter": { files: ["src/renderer/motion-blur.ts", "src/renderer/engine.ts"], effect: "Shutter angle (0-360 degrees) controlling exposure integration window" },
  "render.motionBlur.samples": { files: ["src/renderer/motion-blur.ts", "src/renderer/engine.ts"], effect: "Sub-frame sample count or 'auto' velocity estimation mode" },
  "render.motionBlur.maxSamples": { files: ["src/renderer/motion-blur.ts", "src/renderer/engine.ts"], effect: "Upper cap on motion blur temporal sub-samples per frame" },
  "render.motionBlur.phase": { files: ["src/renderer/motion-blur.ts", "src/renderer/engine.ts"], effect: "Shutter alignment ('centered' or 'forward') relative to frame time" },
  "render.precision": { files: ["src/renderer/hot-buffers.ts", "src/renderer/engine.ts"], effect: "Compositor precision mode ('uint8' or 'float16') for blending" },
  "render.dither": { files: ["src/effects/kernels/dither.ts", "src/renderer/engine.ts", "src/renderer/hot-buffers.ts"], effect: "Frame quantization dither pattern ('blue-noise', 'bayer', 'off')" },
  "render.bitDepth": { files: ["src/encoder/video-args.ts", "src/pipeline/frame-format.ts", "src/audio/muxer.ts"], effect: "Video output bit depth (8-bit or 10-bit pixel pipeline)" },
  "render.cache.boundedLayers": { files: ["src/config/normalize.ts", "src/renderer/cache/manager.ts", "src/renderer/render-plan.ts"], effect: "Enables bounded-LRU layer caching in frame renderer" },
  "render.cache.staticLayers": { files: ["src/config/normalize.ts", "src/renderer/cache/manager.ts", "src/renderer/static-cache.ts"], effect: "Caches invariant visual layers across frames" },
  "render.cache.frameReuse": { files: ["src/config/normalize.ts", "src/renderer/cache/manager.ts", "src/renderer/engine.ts"], effect: "Reuses identical consecutive frames during render" },
  "render.cache.frames": { files: ["src/config/zod-schema.ts", "src/config/normalize.ts", "src/cli/shared/shared.ts"], effect: "Controls frame-level disk/memory cache lookup" },
  "audio.dither": { files: ["src/config/normalize.ts", "src/audio/muxer.ts"], effect: "Applies deterministic TPDF audio dithering when writing 16-bit PCM" },
  "audio.loudness": { files: ["src/audio/loudness-normalize.ts", "src/pipeline/pipeline-audio.ts", "src/audio/prepare.ts"], effect: "Selects EBU R128 / ITU loudness target preset or custom dB limits" },
  "audio.loudness.targetLufs": { files: ["src/audio/prepare.ts", "src/audio/loudness-normalize.ts"], effect: "Integrated loudness target in LUFS when loudness is an object" },
  "audio.loudness.maxTruePeakDb": { files: ["src/audio/prepare.ts", "src/audio/loudness-normalize.ts"], effect: "True-peak ceiling in dBTP during audio normalization" },
  "fonts[].family": { files: ["src/renderer/text/fonts.ts", "src/renderer/text/bundled-fonts.ts", "src/renderer/text/preflight.ts"], effect: "Font family name registered into text shaping and glyph preflight" },
  "fonts[].src": { files: ["src/renderer/text/fonts.ts", "src/renderer/text/preflight.ts", "src/pipeline/dependency-fingerprint.ts"], effect: "Font file path hashed into dependency fingerprint and loaded locally" },
  "fonts[].weight": { files: ["src/renderer/text/fonts.ts", "src/renderer/text/bundled-fonts.ts", "src/renderer/text/engine.ts"], effect: "Font weight descriptor matched during text rendering" },
  "fonts[].style": { files: ["src/renderer/text/fonts.ts", "src/renderer/text/bundled-fonts.ts", "src/renderer/text/engine.ts"], effect: "Font style ('normal' or 'italic') matched during text rendering" },
  "plugins[].source": { files: ["src/plugin/loader.ts", "src/plugin/discover.ts", "src/plugin/descriptor.ts"], effect: "Local or workspace module specifier resolved inside project boundaries" },
  "plugins[].options": { files: ["src/plugin/loader.ts", "src/plugin/registry.ts", "src/plugin/descriptor.ts"], effect: "Plugin initialization options forwarded to plugin lifecycle hooks" },
  "plugins[].enabled": { files: ["src/plugin/loader.ts", "src/plugin/discover.ts"], effect: "Enables or disables a configured plugin entry without removing it" },
  agentRules: { files: ["src/agent/bootloader.ts", "src/cli/pipeline/preview-host.ts"], effect: "Opts out of managed AGENTS.md bootloader injection when false" },
};

function walkRuntimeTs(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "testing") continue;
      walkRuntimeTs(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      out.push(full);
    }
  }
  return out;
}

function propChain(node) {
  const parts = [];
  let cur = node;
  while (cur) {
    if (ts.isPropertyAccessExpression(cur)) {
      parts.unshift(cur.name.text);
      cur = cur.expression;
    } else if (ts.isIdentifier(cur)) {
      parts.unshift(cur.text);
      break;
    } else if (cur.kind === ts.SyntaxKind.ThisKeyword) {
      parts.unshift("this");
      break;
    } else {
      break;
    }
  }
  return parts;
}

function recordChainMatches(parts, relFile, hits) {
  const clean = parts.map((p) => p.replace(/\?$/, ""));
  const joined = clean.join(".");
  for (let i = 0; i < clean.length; i += 1) {
    const slice = clean.slice(i).join(".");
    const existing = hits.get(slice) ?? new Set();
    existing.add(relFile);
    hits.set(slice, existing);
  }
  return joined;
}

function collectAstReferences(srcDir) {
  const files = walkRuntimeTs(srcDir).sort();
  const hits = new Map();
  const propNameHits = new Map();

  for (const file of files) {
    const rel = path.relative(path.dirname(srcDir), file).replaceAll("\\", "/");
    const sf = ts.createSourceFile(rel, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (ts.isPropertyAccessExpression(node)) {
        const parts = propChain(node);
        if (parts.length >= 2) {
          recordChainMatches(parts, rel, hits);
        }
        const leaf = node.name.text;
        const leafSet = propNameHits.get(leaf) ?? new Set();
        leafSet.add(rel);
        propNameHits.set(leaf, leafSet);
      } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
        const keyName = node.propertyName ? node.propertyName.getText(sf) : node.name.getText(sf);
        const set = propNameHits.get(keyName) ?? new Set();
        set.add(rel);
        propNameHits.set(keyName, set);
      } else if (ts.isStringLiteralLike(node) && node.text.includes(".")) {
        const set = hits.get(node.text) ?? new Set();
        set.add(rel);
        hits.set(node.text, set);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  return { hits, propNameHits };
}

function resolveConsumersForField(fieldPath, astIndex, cinecodeDir) {
  const normalized = fieldPath.replace(/\[\]/g, "");
  const parts = normalized.split(".");
  const leaf = parts[parts.length - 1];
  const semantic = SEMANTIC_CONSUMERS[fieldPath];

  const found = new Set();
  for (const candidate of [normalized, `config.${normalized}`, `raw.${normalized}`]) {
    const direct = astIndex.hits.get(candidate);
    if (direct) {
      for (const file of direct) found.add(file);
    }
  }

  if (parts.length >= 2) {
    const sectionAndLeaf = `${parts[parts.length - 2]}.${leaf}`;
    const bySection = astIndex.hits.get(sectionAndLeaf);
    if (bySection) {
      for (const file of bySection) found.add(file);
    }
  }

  if (found.size === 0 && !semantic && leaf) {
    const byLeaf = astIndex.propNameHits.get(leaf);
    if (byLeaf) {
      for (const file of byLeaf) {
        if (!file.startsWith("src/config/zod-schema")) found.add(file);
      }
    }
  }

  if (semantic) {
    for (const file of semantic.files) {
      if (existsSync(path.join(cinecodeDir, file))) found.add(file);
    }
  }

  const filtered = [...found].filter((f) => f !== "src/config/zod-schema.ts" && existsSync(path.join(cinecodeDir, f))).sort();
  if (filtered.length === 0 && semantic?.files.length) {
    filtered.push(...semantic.files.filter((f) => existsSync(path.join(cinecodeDir, f))));
  }

  const effect =
    semantic?.effect ??
    (filtered.length > 0
      ? `Consumed by ${filtered.slice(0, 3).map((f) => `\`${f}\``).join(", ")}`
      : "");

  return { consumers: filtered, effect };
}

/** Maps every config schema field path to its real runtime consumers via TypeScript AST scanning. */
export function scanConfigConsumers(fields, rootDir = repoRoot) {
  const cinecodeDir = path.join(rootDir, "packages", "cinecode");
  const srcDir = path.join(cinecodeDir, "src");
  const astIndex = collectAstReferences(srcDir);

  const inventory = [];
  const orphans = [];

  for (const field of fields) {
    const resolved = resolveConsumersForField(field.path, astIndex, cinecodeDir);
    if (resolved.consumers.length === 0) {
      orphans.push(field.path);
    }
    inventory.push({
      path: field.path,
      type: field.type,
      values: field.values,
      required: field.required,
      consumers: resolved.consumers,
      effect: resolved.effect,
    });
  }

  return { inventory, orphans };
}
