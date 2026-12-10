import {
  buildReconciledPage,
  clampText,
  escapeCell,
  HARD_MAX_LEAF_TOKENS,
  INDEX_MAX_TOKENS,
  LLMS_MAX_TOKENS,
  SHARD_TRIGGER_TOKENS,
} from "./renderers.mjs";
import { estimateTokens, formatFrontmatter, parseFrontmatter } from "./frontmatter.mjs";

const CONFIG_GROUPS = [
  { id: "project", title: "Project & Roots Config", desc: "Entry, Four Roots, inheritance, and agent bootloader settings." },
  { id: "video-dev", title: "Video, Images, Fonts & Dev Config", desc: "Composition defaults, still settings, fonts, and HMR dev server." },
  { id: "render-encoding", title: "Render Encoding Config", desc: "Format, codec, CRF, bitrate, alpha, two-pass, and platform presets." },
  { id: "render-pipeline", title: "Render Pipeline & Cache Config", desc: "Concurrency, chunk size, memory budget, color, motion blur, and cache." },
  { id: "audio-plugins-media", title: "Audio, Plugins & Media Config", desc: "Audio loudness, plugin loading, binary overrides, and media limits." },
];

function splitBucketedRows(rows, buildShard, maxTokens = SHARD_TRIGGER_TOKENS) {
  const shards = [];
  let bucket = [];
  for (const row of rows) {
    const candidate = [...bucket, row];
    if (bucket.length > 0 && estimateTokens(buildShard(candidate, shards.length + 1, 9)) > maxTokens) {
      shards.push(bucket);
      bucket = [row];
    } else {
      bucket = candidate;
    }
  }
  if (bucket.length > 0) shards.push(bucket);
  return shards;
}

/** Renders sharded config reference pages covering 100% of config fields and AST consumers. */
export function renderConfigPages(schemaContract, existingMap) {
  const pages = new Map();
  const groupLinks = [];

  for (const group of CONFIG_GROUPS) {
    const fields = schemaContract.configFields.filter((f) => f.group === group.id);
    const rows = fields.map((f) => {
      const def = f.default !== undefined ? `\`${JSON.stringify(f.default)}\`` : "—";
      const consumers = f.consumers.slice(0, 2).map((c) => `\`${c}\``).join(", ");
      return `| \`${f.path}\` | ${escapeCell(clampText(f.type, 36))} | ${escapeCell(clampText(def, 28))} | ${consumers} |`;
    });
    const makeTable = (slice) =>
      ["| Key | Type | Default | Consumers |", "| --- | --- | --- | --- |", ...slice].join("\n");

    const baseRel = `reference/config/${group.id}.md`;
    const baseMeta = {
      id: `reference-config-${group.id}`,
      title: group.title,
      description: group.desc,
      kind: "reference",
      contract: { type: "config", target: group.id },
      stability: "stable",
      since: "1.0.0",
      deprecated: false,
      replaced_by: null,
      token_budget: HARD_MAX_LEAF_TOKENS,
      related: ["reference/config/index.md"],
    };

    const freshSingle = buildReconciledPage(
      baseRel,
      baseMeta,
      `# ${group.title}\n\n${group.desc}\n\n<!-- GENERATED:START id="fields" -->\n${makeTable(rows)}\n<!-- GENERATED:END -->`,
      { fields: makeTable(rows) },
      null,
    );

    if (estimateTokens(freshSingle) <= SHARD_TRIGGER_TOKENS) {
      pages.set(
        baseRel,
        buildReconciledPage(
          baseRel,
          baseMeta,
          `# ${group.title}\n\n${group.desc}\n\n<!-- GENERATED:START id="fields" -->\n${makeTable(rows)}\n<!-- GENERATED:END -->`,
          { fields: makeTable(rows) },
          existingMap,
        ),
      );
      groupLinks.push(`| [${group.title}](./${group.id}.md) | ${fields.length} | ${group.desc} |`);
      continue;
    }

    const shards = splitBucketedRows(rows, (slice, idx, total) => {
      const sRel = `reference/config/${group.id}-${idx}.md`;
      const tbl = makeTable(slice);
      return buildReconciledPage(
        sRel,
        { ...baseMeta, id: `reference-config-${group.id}-${idx}`, title: `${group.title} (${idx}/${total})` },
        `# ${group.title} (${idx}/${total})\n\n<!-- GENERATED:START id="fields" -->\n${tbl}\n<!-- GENERATED:END -->`,
        { fields: tbl },
        existingMap,
      );
    });

    const shardList = [];
    for (let i = 0; i < shards.length; i += 1) {
      const n = i + 1;
      const sRel = `reference/config/${group.id}-${n}.md`;
      const tbl = makeTable(shards[i]);
      pages.set(
        sRel,
        buildReconciledPage(
          sRel,
          { ...baseMeta, id: `reference-config-${group.id}-${n}`, title: `${group.title} (${n}/${shards.length})`, related: [baseRel] },
          `# ${group.title} (${n}/${shards.length})\n\n<!-- GENERATED:START id="fields" -->\n${tbl}\n<!-- GENERATED:END -->`,
          { fields: tbl },
          existingMap,
        ),
      );
      shardList.push(`- [Part ${n}](./${group.id}-${n}.md) (${shards[i].length} keys)`);
    }
    const listText = shardList.join("\n");
    pages.set(
      baseRel,
      buildReconciledPage(
        baseRel,
        { ...baseMeta, kind: "index", token_budget: INDEX_MAX_TOKENS },
        `# ${group.title}\n\n${group.desc}\n\n<!-- GENERATED:START id="fields" -->\n${listText}\n<!-- GENERATED:END -->`,
        { fields: listText },
        existingMap,
      ),
    );
    groupLinks.push(`| [${group.title}](./${group.id}.md) | ${fields.length} (${shards.length} shards) | ${group.desc} |`);
  }

  const indexTable = ["| Section | Keys | Scope |", "| --- | --- | --- |", ...groupLinks].join("\n");
  pages.set(
    "reference/config/index.md",
    buildReconciledPage(
      "reference/config/index.md",
      {
        id: "reference-config-index",
        title: "Configuration Reference",
        description: "Sharded schema reference for cinecode.config.ts and runtime consumers.",
        kind: "index",
        contract: { type: "config-index", target: "cinecode.schema.json" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: INDEX_MAX_TOKENS,
        related: ["reference/schemas/config-schema.md", "guides/upgrading/v1-to-v2.md"],
      },
      `# Configuration Reference\n\nAll keys validated by \`CinecodeConfigInputSchema\` (\`schemaVersion: 2\`).\n\n<!-- GENERATED:START id="sections" -->\n${indexTable}\n<!-- GENERATED:END -->`,
      { sections: indexTable },
      existingMap,
    ),
  );

  return pages;
}

/** Renders schema reference pages (config JSON schema, manifest schema, AIR schema & clips). */
export function renderSchemaPages(schemaContract, existingMap) {
  const pages = new Map();

  const configTop = Object.keys(schemaContract.configSchema.properties ?? {}).map((k) => `\`${k}\``).join(", ");
  pages.set(
    "reference/schemas/config-schema.md",
    buildReconciledPage(
      "reference/schemas/config-schema.md",
      {
        id: "reference-schemas-config",
        title: "Config JSON Schema",
        description: "Draft-07 JSON Schema contract for cinecode.config.ts.",
        kind: "reference",
        contract: { type: "schema", target: "cinecode.schema.json" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["reference/config/index.md", "reference/cli/schema.md"],
      },
      `# Config JSON Schema\n\nInspect offline via \`cinecode schema config --json\`.\n\n<!-- GENERATED:START id="schema" -->\n- **$schema:** \`${schemaContract.configSchema.$schema}\`\n- **Top-level keys:** ${configTop}\n<!-- GENERATED:END -->`,
      { schema: `- **$schema:** \`${schemaContract.configSchema.$schema}\`\n- **Top-level keys:** ${configTop}` },
      existingMap,
    ),
  );

  const airTopRows = schemaContract.airTopProps.map(
    (p) => `| \`${p.name}\` | ${escapeCell(p.type)} | ${p.required ? "yes" : "no"} | ${p.default !== undefined ? `\`${JSON.stringify(p.default)}\`` : "—"} |`,
  );
  const airTopTable = ["| Key | Type | Required | Default |", "| --- | --- | --- | --- |", ...airTopRows].join("\n");
  pages.set(
    "reference/schemas/air-schema.md",
    buildReconciledPage(
      "reference/schemas/air-schema.md",
      {
        id: "reference-schemas-air",
        title: "AIR v1 Schema",
        description: "Authoring Intermediate Representation v1 top-level contract.",
        kind: "reference",
        contract: { type: "schema", target: "cinecode.air.schema.json" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["reference/schemas/air-clips.md", "reference/cli/schema.md"],
      },
      [
        "# AIR v1 Schema",
        "",
        `Inspect offline via \`cinecode schema air --json\`. Container node types: ${schemaContract.airContainerTypes.map((c) => `\`${c}\``).join(", ")}.`,
        "",
        '<!-- GENERATED:START id="air" -->',
        airTopTable,
        "<!-- GENERATED:END -->",
      ].join("\n"),
      { air: airTopTable },
      existingMap,
    ),
  );

  const clipRows = schemaContract.airClipTypes.map((c) => {
    const req = c.required.filter((r) => r !== "type").join(", ") || "—";
    const props = clampText(c.properties.slice(0, 8).join(", "), 64);
    return `| \`${c.type}\` | ${escapeCell(req)} | ${escapeCell(props)} |`;
  });
  const clipMakeTable = (slice) => ["| Clip Type | Required | Key Properties |", "| --- | --- | --- |", ...slice].join("\n");
  const clipShards = splitBucketedRows(clipRows, (slice, idx, total) => {
    const rel = `reference/schemas/air-clips-${idx}.md`;
    const tbl = clipMakeTable(slice);
    return buildReconciledPage(
      rel,
      {
        id: `reference-schemas-air-clips-${idx}`,
        title: `AIR Clip Types (${idx}/${total})`,
        description: "AIR v1 discriminated leaf clip schemas.",
        kind: "reference",
        contract: { type: "schema", target: "AirLeafNodeSchema" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["reference/schemas/air-clips.md"],
      },
      `# AIR Clip Types (${idx}/${total})\n\n<!-- GENERATED:START id="clips" -->\n${tbl}\n<!-- GENERATED:END -->`,
      { clips: tbl },
      existingMap,
    );
  });

  if (clipShards.length === 1) {
    const tbl = clipMakeTable(clipShards[0]);
    pages.set(
      "reference/schemas/air-clips.md",
      buildReconciledPage(
        "reference/schemas/air-clips.md",
        {
          id: "reference-schemas-air-clips",
          title: "AIR Clip Types",
          description: "All 23 AIR v1 discriminated leaf clip schemas.",
          kind: "reference",
          contract: { type: "schema", target: "AirLeafNodeSchema" },
          stability: "stable",
          since: "1.0.0",
          deprecated: false,
          replaced_by: null,
          token_budget: HARD_MAX_LEAF_TOKENS,
          related: ["reference/schemas/air-schema.md"],
        },
        `# AIR Clip Types\n\n<!-- GENERATED:START id="clips" -->\n${tbl}\n<!-- GENERATED:END -->`,
        { clips: tbl },
        existingMap,
      ),
    );
  } else {
    const shardLinks = [];
    for (let i = 0; i < clipShards.length; i += 1) {
      const n = i + 1;
      const rel = `reference/schemas/air-clips-${n}.md`;
      const tbl = clipMakeTable(clipShards[i]);
      pages.set(
        rel,
        buildReconciledPage(
          rel,
          {
            id: `reference-schemas-air-clips-${n}`,
            title: `AIR Clip Types (${n}/${clipShards.length})`,
            description: "AIR v1 discriminated leaf clip schemas.",
            kind: "reference",
            contract: { type: "schema", target: "AirLeafNodeSchema" },
            stability: "stable",
            since: "1.0.0",
            deprecated: false,
            replaced_by: null,
            token_budget: HARD_MAX_LEAF_TOKENS,
            related: ["reference/schemas/air-clips.md"],
          },
          `# AIR Clip Types (${n}/${clipShards.length})\n\n<!-- GENERATED:START id="clips" -->\n${tbl}\n<!-- GENERATED:END -->`,
          { clips: tbl },
          existingMap,
        ),
      );
      shardLinks.push(`- [Part ${n}](./air-clips-${n}.md) (${clipShards[i].length} clip types)`);
    }
    pages.set(
      "reference/schemas/air-clips.md",
      buildReconciledPage(
        "reference/schemas/air-clips.md",
        {
          id: "reference-schemas-air-clips",
          title: "AIR Clip Types",
          description: "Shard index for AIR v1 leaf clip types.",
          kind: "index",
          contract: { type: "schema", target: "AirLeafNodeSchema" },
          stability: "stable",
          since: "1.0.0",
          deprecated: false,
          replaced_by: null,
          token_budget: INDEX_MAX_TOKENS,
          related: ["reference/schemas/air-schema.md"],
        },
        `# AIR Clip Types\n\n<!-- GENERATED:START id="clips" -->\n${shardLinks.join("\n")}\n<!-- GENERATED:END -->`,
        { clips: shardLinks.join("\n") },
        existingMap,
      ),
    );
  }

  pages.set(
    "reference/schemas/manifest-reference.md",
    buildReconciledPage(
      "reference/schemas/manifest-reference.md",
      {
        id: "reference-schemas-manifest",
        title: "Manifest Schema (main.ts)",
        description: "Multi-file manifest fields for images, audio, scenes, and timelines.",
        kind: "reference",
        contract: { type: "schema", target: "MainManifest" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["getting-started/project-layout.md", "reference/schemas/air-schema.md"],
      },
      [
        "# Manifest Schema (`main.ts`)",
        "",
        "Single-file projects export `compose(...)`; multi-file manifests export `defineMain({ images, audio, scenes, timelines })` referencing files in `src/`.",
        "",
        '<!-- GENERATED:START id="manifest" -->',
        "| Section | Required Key | Purpose |",
        "| --- | --- | --- |",
        "| `images[]` | `id`, `file` | Standalone still image generators (`png`, `jpg`, `webp`) |",
        "| `audio[]` | `id`, `file` or `src` | Audio beds and procedural sound tracks |",
        "| `scenes[]` | `id`, `file` | Reusable multi-track visual scenes |",
        "| `timelines[]` | `id`, `file` or `sceneRefs` | Top-level renderable timelines (never both `file` and `sceneRefs`) |",
        "<!-- GENERATED:END -->",
      ].join("\n"),
      {},
      existingMap,
    ),
  );

  pages.set(
    "reference/schemas/index.md",
    buildReconciledPage(
      "reference/schemas/index.md",
      {
        id: "reference-schemas-index",
        title: "Schemas Reference",
        description: "Config JSON schema, AIR v1 schema, clip types, and manifest structure.",
        kind: "index",
        contract: { type: "schema-index", target: "schemas" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: INDEX_MAX_TOKENS,
        related: ["reference/index.md"],
      },
      [
        "# Schemas Reference",
        "",
        "- [Config JSON Schema](./config-schema.md)",
        "- [Manifest Schema](./manifest-reference.md)",
        "- [AIR v1 Schema](./air-schema.md)",
        "- [AIR Clip Types](./air-clips.md)",
      ].join("\n"),
      {},
      existingMap,
    ),
  );

  return pages;
}

/** Renders output format and platform preset architecture matrices. */
export function renderArchitectureDataPages(schemaContract, existingMap) {
  const pages = new Map();

  const planRows = schemaContract.outputPlans.map((p) => {
    const codecs = p.codecs.length > 0 ? p.codecs.join(", ") : "—";
    const alpha = p.alpha ? `yes (${p.alphaPixFmt ?? p.pixFmt ?? "rgba"})` : "no";
    const ext = p.extension || "dir";
    return `| \`${p.format}\` | ${p.strategy} | ${escapeCell(codecs)} | ${alpha} | \`${ext}\` |`;
  });
  const planTable = ["| Format | Strategy | Codecs | Alpha | Ext |", "| --- | --- | --- | --- | --- |", ...planRows].join("\n");

  pages.set(
    "architecture/output-formats.md",
    buildReconciledPage(
      "architecture/output-formats.md",
      {
        id: "architecture-output-formats",
        title: "Output Formats & Containers",
        description: "Authoritative OUTPUT_PLANS matrix for video, still, vector, PDF, audio, and story targets.",
        kind: "architecture",
        contract: { type: "output-plans", target: "OUTPUT_PLANS" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["architecture/platform-presets.md", "reference/cli/render.md"],
      },
      `# Output Formats & Containers\n\nAll ${schemaContract.outputFormats.length} render formats derived from \`OUTPUT_PLANS\`.\n\n<!-- GENERATED:START id="plans" -->\n${planTable}\n<!-- GENERATED:END -->`,
      { plans: planTable },
      existingMap,
    ),
  );

  const presetRows = schemaContract.platformPresets.map(
    (p) => `| \`${p.id}\` | \`${p.format}\` | ${p.width}x${p.height} | ${p.fps} | \`${p.video.codec}\` (CRF ${p.video.crf}) |`,
  );
  const presetTable = ["| Preset | Format | Size | FPS | Video |", "| --- | --- | --- | --- | --- |", ...presetRows].join("\n");
  pages.set(
    "architecture/platform-presets.md",
    buildReconciledPage(
      "architecture/platform-presets.md",
      {
        id: "architecture-platform-presets",
        title: "Platform Delivery Presets",
        description: "Platform preset definitions shared across config, CLI, and encoder.",
        kind: "architecture",
        contract: { type: "presets", target: "PLATFORM_PRESETS" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["architecture/output-formats.md", "reference/cli/render.md"],
      },
      `# Platform Delivery Presets\n\nAll ${schemaContract.platformPresets.length} presets from \`PLATFORM_PRESET_MAP\`.\n\n<!-- GENERATED:START id="presets" -->\n${presetTable}\n<!-- GENERATED:END -->`,
      { presets: presetTable },
      existingMap,
    ),
  );

  return pages;
}

/** Renders Tier 3B error micro-pages (strictly 120–250 tokens each) and messages/index.md. */
export function renderErrorMessagePages(errorsContract, existingMap) {
  const pages = new Map();
  const categories = new Map();

  for (const err of errorsContract.errors) {
    const list = categories.get(err.category) ?? [];
    list.push(err);
    categories.set(err.category, list);

    const rel = err.docPath;
    const renderMsg = (compactLevel) => {
      const meta = {
        id: `message-${err.slug}`,
        title: err.code,
        description: clampText(err.message, compactLevel >= 2 ? 48 : 84),
        kind: "message",
        contract: { type: "error", target: err.code },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: 250,
        related: compactLevel >= 1 ? [] : ["reference/cli/explain.md"],
      };
      const lines = [
        `# ${err.code} — ${err.category} error`,
        "",
        `- **Exit Code:** \`${err.exitCode}\` (\`${err.exitName}\`)`,
        `- **Message:** \`${err.message}\``,
        "",
        "## Fix Hint",
        "",
        err.fixHint,
      ];
      if (compactLevel === -1) {
        lines.push(
          "",
          `Run \`cinecode explain ${err.code} --verbose\` to print local diagnostics and verify input paths before retrying.`,
        );
      } else if (compactLevel === 0) {
        lines.push("", `Inspect details offline via \`cinecode explain ${err.code}\`.`);
      }
      return `${formatFrontmatter(meta)}\n\n${lines.join("\n")}\n`;
    };

    let doc = renderMsg(0);
    if (estimateTokens(doc) < 120) doc = renderMsg(-1);
    if (estimateTokens(doc) > 250) doc = renderMsg(1);
    if (estimateTokens(doc) > 250) doc = renderMsg(2);
    pages.set(rel, doc);
  }

  const catRows = [...categories.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([cat, list]) => {
      const sample = list.slice(0, 3).map((e) => `[\`${e.code}\`](./${e.slug}.md)`).join(", ");
      return `| ${cat} | ${list.length} | ${sample} |`;
    });
  const catTable = ["| Category | Count | Sample Codes |", "| --- | --- | --- |", ...catRows].join("\n");

  pages.set(
    "messages/index.md",
    buildReconciledPage(
      "messages/index.md",
      {
        id: "messages-index",
        title: "Error Code Catalog",
        description: "CCxxxx error code index and offline diagnostic lookup.",
        kind: "index",
        contract: { type: "errors-index", target: "ErrorCode" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: INDEX_MAX_TOKENS,
        related: ["reference/cli/explain.md", "reference/cli/exit-codes.md"],
      },
      [
        "# Error Code Catalog",
        "",
        `${errorsContract.count} registered \`CCxxxx\` codes. Resolve any code offline with \`cinecode explain <CCxxxx>\` or browse [llms-messages.txt](../llms-messages.txt).`,
        "",
        '<!-- GENERATED:START id="categories" -->',
        catTable,
        "<!-- GENERATED:END -->",
      ].join("\n"),
      { categories: catTable },
      existingMap,
    ),
  );

  return pages;
}

/** Builds Tier 1B llms.txt (<= 3,500 tokens), auto-sharding large domains into llms-<domain>.txt. */
export function renderLlmsCatalog(pagesMap, version) {
  const entries = [];
  for (const [relPath, content] of [...pagesMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!relPath.endsWith(".md")) continue;
    const { data } = parseFrontmatter(content);
    if (!data) continue;
    entries.push({
      path: relPath,
      title: String(data.title ?? relPath),
      desc: clampText(data.description ?? "", 90),
      kind: data.kind,
    });
  }

  const formatLine = (e) => `- [${e.title}](${e.path}): ${e.desc}`;
  const fullBody = [
    `# Cinecode Documentation Catalog (v${version})`,
    "",
    "> Progressive lookup: start at index.md or llms.txt, then fetch at most one leaf page.",
    "",
    ...entries.map(formatLine),
    "",
  ].join("\n");

  const out = new Map();
  if (estimateTokens(fullBody) <= LLMS_MAX_TOKENS) {
    out.set("llms.txt", fullBody);
    return out;
  }

  // Shard bulky domains (messages/, reference/api/) while keeping core, CLI, config, schemas in llms.txt.
  const shardGroups = [
    { file: "llms-messages.txt", title: "Cinecode Error Code Micro-Pages", match: (p) => p.startsWith("messages/") && p !== "messages/index.md" },
    { file: "llms-api.txt", title: "Cinecode API Reference Shards", match: (p) => p.startsWith("reference/api/") && p !== "reference/api/index.md" },
  ];

  const mainEntries = [];
  const bucketed = new Map(shardGroups.map((g) => [g.file, []]));
  for (const entry of entries) {
    const grp = shardGroups.find((g) => g.match(entry.path));
    if (grp) bucketed.get(grp.file).push(entry);
    else mainEntries.push(entry);
  }

  const shardRefs = [];
  for (const grp of shardGroups) {
    const items = bucketed.get(grp.file);
    if (items.length === 0) continue;
    const content = [`# ${grp.title} (v${version})`, "", ...items.map(formatLine), ""].join("\n");
    if (estimateTokens(content) <= LLMS_MAX_TOKENS) {
      out.set(grp.file, content);
      shardRefs.push(`- [${grp.title}](${grp.file}): ${items.length} entries`);
    } else {
      const mid = Math.ceil(items.length / 2);
      const base = grp.file.replace(/\.txt$/, "");
      const p1 = `${base}-1.txt`;
      const p2 = `${base}-2.txt`;
      out.set(p1, [`# ${grp.title} Part 1 (v${version})`, "", ...items.slice(0, mid).map(formatLine), ""].join("\n"));
      out.set(p2, [`# ${grp.title} Part 2 (v${version})`, "", ...items.slice(mid).map(formatLine), ""].join("\n"));
      shardRefs.push(`- [${grp.title} Part 1](${p1}): ${mid} entries`);
      shardRefs.push(`- [${grp.title} Part 2](${p2}): ${items.length - mid} entries`);
    }
  }

  const mainContent = [
    `# Cinecode Documentation Catalog (v${version})`,
    "",
    "> Progressive 3-hop lookup: index.md/llms.txt -> domain shard/index -> single leaf (<=1,500 tokens).",
    "",
    "## Sharded Domain Catalogs",
    "",
    ...shardRefs,
    "",
    "## Core, CLI, Config, Schemas & Guides",
    "",
    ...mainEntries.map(formatLine),
    "",
  ].join("\n");

  out.set("llms.txt", mainContent);
  return out;
}
