import {
  applyDeprecationBanner,
  estimateTokens,
  formatFrontmatter,
  parseFrontmatter,
  reconcileGeneratedMarkers,
} from "./frontmatter.mjs";

export const SHARD_TRIGGER_TOKENS = 1200;
export const HARD_MAX_LEAF_TOKENS = 1500;
export const INDEX_MAX_TOKENS = 800;
export const LLMS_MAX_TOKENS = 3500;

export function escapeCell(val) {
  return String(val ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

export function clampText(val, max = 72) {
  const s = String(val ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 3)}...`;
}

/** Builds a page from frontmatter defaults + prose template + generated blocks, preserving existing human prose. */
export function buildReconciledPage(relPath, defaultMeta, defaultBody, blocks, existingMap) {
  const prevRaw = existingMap?.get(relPath);
  let meta = defaultMeta;
  let body = defaultBody;

  if (prevRaw) {
    const parsed = parseFrontmatter(prevRaw);
    if (parsed.data) {
      meta = {
        ...defaultMeta,
        ...parsed.data,
        contract: parsed.data.contract ?? defaultMeta.contract,
        token_budget: defaultMeta.token_budget,
      };
    }
    if (parsed.body.trim().length > 0) {
      body = parsed.body.trimStart();
    }
  }

  let reconciledBody = reconcileGeneratedMarkers(body, blocks);
  reconciledBody = applyDeprecationBanner(reconciledBody, meta, relPath).trimEnd();
  return `${formatFrontmatter(meta)}\n\n${reconciledBody}\n`;
}

function splitRowsByTokenBudget(rows, makePage, maxTokens = SHARD_TRIGGER_TOKENS) {
  const shards = [];
  let bucket = [];
  for (const row of rows) {
    const candidate = [...bucket, row];
    const probe = makePage(candidate, shards.length + 1, 99);
    if (bucket.length > 0 && estimateTokens(probe) > maxTokens) {
      shards.push(bucket);
      bucket = [row];
    } else {
      bucket = candidate;
    }
  }
  if (bucket.length > 0) shards.push(bucket);
  return shards;
}

/** Renders API reference pages (index + per-subpath leaves, auto-sharded when > 1,200 tokens). */
export function renderApiPages(exportsContract, existingMap) {
  const pages = new Map();
  const indexRows = [];

  for (const entry of exportsContract.exports) {
    const baseRel = `reference/api/${entry.slug}.md`;
    const rows =
      entry.symbols.length > 0
        ? entry.symbols.map((sym) => {
            const dep = sym.deprecated ? " *(deprecated)*" : "";
            const sig = clampText(sym.signature || sym.kind, 60);
            return `| \`${escapeCell(sym.name)}\` | ${sym.kind}${dep} | \`${escapeCell(sig)}\` |`;
          })
        : ["| *(side-effect module)* | preload | `node --import cinecode/loader-preload` |"];

    const makeTable = (slice) => [
      "| Symbol | Kind | Signature |",
      "| --- | --- | --- |",
      ...slice,
    ].join("\n");

    const singleMeta = {
      id: `reference-api-${entry.slug}`,
      title: entry.importSpecifier,
      description: `API exports for ${entry.importSpecifier}.`,
      kind: "reference",
      contract: { type: "api", target: entry.subpath },
      stability: "stable",
      since: "1.0.0",
      deprecated: false,
      replaced_by: null,
      token_budget: HARD_MAX_LEAF_TOKENS,
      related: ["reference/api/index.md"],
    };

    const singleBody = [
      `# \`${entry.importSpecifier}\``,
      "",
      `Import from \`${entry.importSpecifier}\` (${entry.symbolCount} exported symbol(s)).`,
      "",
      '<!-- GENERATED:START id="exports" -->',
      makeTable(rows),
      "<!-- GENERATED:END -->",
    ].join("\n");

    const freshSingleDoc = buildReconciledPage(baseRel, singleMeta, singleBody, { exports: makeTable(rows) }, null);

    if (estimateTokens(freshSingleDoc) <= SHARD_TRIGGER_TOKENS) {
      pages.set(baseRel, buildReconciledPage(baseRel, singleMeta, singleBody, { exports: makeTable(rows) }, existingMap));
      indexRows.push(`| [\`${entry.importSpecifier}\`](./${entry.slug}.md) | ${entry.symbolCount} | \`${entry.typesPath ?? "—"}\` |`);
      continue;
    }

    const shards = splitRowsByTokenBudget(rows, (slice, idx, total) => {
      const shardRel = `reference/api/${entry.slug}-${idx}.md`;
      const meta = {
        ...singleMeta,
        id: `reference-api-${entry.slug}-${idx}`,
        title: `${entry.importSpecifier} (${idx}/${total})`,
        related: [`reference/api/${entry.slug}.md`],
      };
      const table = makeTable(slice);
      const body = [
        `# \`${entry.importSpecifier}\` (Part ${idx}/${total})`,
        "",
        `Shard ${idx} of ${total} for \`${entry.importSpecifier}\`.`,
        "",
        '<!-- GENERATED:START id="exports" -->',
        table,
        "<!-- GENERATED:END -->",
      ].join("\n");
      return buildReconciledPage(shardRel, meta, body, { exports: table }, existingMap);
    });

    const shardLinks = [];
    for (let i = 0; i < shards.length; i += 1) {
      const partNum = i + 1;
      const shardRel = `reference/api/${entry.slug}-${partNum}.md`;
      const shardMeta = {
        ...singleMeta,
        id: `reference-api-${entry.slug}-${partNum}`,
        title: `${entry.importSpecifier} (${partNum}/${shards.length})`,
        description: `API exports shard ${partNum} for ${entry.importSpecifier}.`,
        related: [`reference/api/${entry.slug}.md`],
      };
      const table = makeTable(shards[i]);
      const shardBody = [
        `# \`${entry.importSpecifier}\` (Part ${partNum}/${shards.length})`,
        "",
        `Shard ${partNum} of ${shards.length} for \`${entry.importSpecifier}\`.`,
        "",
        '<!-- GENERATED:START id="exports" -->',
        table,
        "<!-- GENERATED:END -->",
      ].join("\n");
      pages.set(shardRel, buildReconciledPage(shardRel, shardMeta, shardBody, { exports: table }, existingMap));
      shardLinks.push(`- [Part ${partNum}](./${entry.slug}-${partNum}.md) (${shards[i].length} symbols)`);
    }

    const indexMeta = {
      ...singleMeta,
      kind: "index",
      token_budget: INDEX_MAX_TOKENS,
      description: `Shard index for ${entry.importSpecifier} (${entry.symbolCount} symbols).`,
    };
    const shardBlock = shardLinks.join("\n");
    const indexBody = [
      `# \`${entry.importSpecifier}\``,
      "",
      `${entry.symbolCount} exported symbols sharded across ${shards.length} leaf docs (\`<=${HARD_MAX_LEAF_TOKENS}\` tokens each).`,
      "",
      '<!-- GENERATED:START id="shards" -->',
      shardBlock,
      "<!-- GENERATED:END -->",
    ].join("\n");
    pages.set(baseRel, buildReconciledPage(baseRel, indexMeta, indexBody, { shards: shardBlock }, existingMap));
    indexRows.push(`| [\`${entry.importSpecifier}\`](./${entry.slug}.md) | ${entry.symbolCount} | ${shards.length} shards |`);
  }

  const apiIndexRel = "reference/api/index.md";
  const indexTable = [
    "| Subpath | Symbols | Target |",
    "| --- | --- | --- |",
    ...indexRows,
  ].join("\n");
  const apiIndexMeta = {
    id: "reference-api-index",
    title: "API Reference",
    description: "Package subpaths and TypeScript exports for cinecode.",
    kind: "index",
    contract: { type: "api-index", target: "package.json#exports" },
    stability: "stable",
    since: "1.0.0",
    deprecated: false,
    replaced_by: null,
    token_budget: INDEX_MAX_TOKENS,
    related: ["reference/index.md", "reference/api/root.md"],
  };
  const apiIndexBody = [
    "# API Reference",
    "",
    `${exportsContract.exportCount} entrypoints (${exportsContract.totalSymbols} symbols).`,
    "",
    '<!-- GENERATED:START id="subpaths" -->',
    indexTable,
    "<!-- GENERATED:END -->",
  ].join("\n");
  const apiIndexDoc = buildReconciledPage(apiIndexRel, apiIndexMeta, apiIndexBody, { subpaths: indexTable }, existingMap);
  if (estimateTokens(apiIndexDoc) <= INDEX_MAX_TOKENS) {
    pages.set(apiIndexRel, apiIndexDoc);
  } else {
    // Shard the API subpath index if subpaths ever grow past 800 tokens.
    const shards = splitRowsByTokenBudget(indexRows, (slice, idx, total) => {
      const shardRel = `reference/api/index-${idx}.md`;
      const tbl = ["| Subpath | Symbols | Target |", "| --- | --- | --- |", ...slice].join("\n");
      return buildReconciledPage(
        shardRel,
        { ...apiIndexMeta, id: `reference-api-index-${idx}`, title: `API Reference (${idx}/${total})` },
        `# API Reference (${idx}/${total})\n\n<!-- GENERATED:START id="subpaths" -->\n${tbl}\n<!-- GENERATED:END -->`,
        { subpaths: tbl },
        existingMap,
      );
    }, 650);
    const links = [];
    for (let i = 0; i < shards.length; i += 1) {
      const shardRel = `reference/api/index-${i + 1}.md`;
      const tbl = ["| Subpath | Symbols | Target |", "| --- | --- | --- |", ...shards[i]].join("\n");
      pages.set(
        shardRel,
        buildReconciledPage(
          shardRel,
          { ...apiIndexMeta, id: `reference-api-index-${i + 1}`, title: `API Reference (${i + 1}/${shards.length})` },
          `# API Reference (${i + 1}/${shards.length})\n\n<!-- GENERATED:START id="subpaths" -->\n${tbl}\n<!-- GENERATED:END -->`,
          { subpaths: tbl },
          existingMap,
        ),
      );
      links.push(`- [API Subpaths Part ${i + 1}](./index-${i + 1}.md) (${shards[i].length} entries)`);
    }
    const listText = links.join("\n");
    pages.set(
      apiIndexRel,
      buildReconciledPage(
        apiIndexRel,
        apiIndexMeta,
        `# API Reference\n\n${exportsContract.exportCount} entrypoints (${exportsContract.totalSymbols} symbols).\n\n<!-- GENERATED:START id="subpaths" -->\n${listText}\n<!-- GENERATED:END -->`,
        { subpaths: listText },
        existingMap,
      ),
    );
  }

  return pages;
}

/** Renders CLI reference pages (index, global-options, exit-codes, per-command + auto-sharded options). */
export function renderCliPages(cliContract, existingMap) {
  const pages = new Map();

  const globalRows = cliContract.globalOptions.map(
    (opt) => `| \`${escapeCell(opt.flags)}\` | ${escapeCell(opt.description)} |`,
  );
  const globalTable = ["| Flag | Description |", "| --- | --- |", ...globalRows].join("\n");
  pages.set(
    "reference/cli/global-options.md",
    buildReconciledPage(
      "reference/cli/global-options.md",
      {
        id: "reference-cli-global-options",
        title: "CLI Global Options",
        description: "Global flags shared across all cinecode CLI commands.",
        kind: "reference",
        contract: { type: "cli-global", target: "GLOBAL_OPTIONS" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["reference/cli/index.md"],
      },
      `# CLI Global Options\n\n<!-- GENERATED:START id="globals" -->\n${globalTable}\n<!-- GENERATED:END -->`,
      { globals: globalTable },
      existingMap,
    ),
  );

  const exitRows = cliContract.exitCodes.map((e) => `| \`${e.code}\` | \`${e.name}\` | ${escapeCell(e.meaning)} |`);
  const exitTable = ["| Code | Name | Meaning |", "| --- | --- | --- |", ...exitRows].join("\n");
  pages.set(
    "reference/cli/exit-codes.md",
    buildReconciledPage(
      "reference/cli/exit-codes.md",
      {
        id: "reference-cli-exit-codes",
        title: "CLI Exit Codes",
        description: "Deterministic exit code table and CCxxxx mapping rules.",
        kind: "reference",
        contract: { type: "cli-exit-codes", target: "EXIT_CODES" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: HARD_MAX_LEAF_TOKENS,
        related: ["reference/cli/index.md", "messages/index.md"],
      },
      `# CLI Exit Codes\n\nMachine envelope \`schemaVersion\`: \`${cliContract.versions.machineSchema}\`.\n\n<!-- GENERATED:START id="exits" -->\n${exitTable}\n<!-- GENERATED:END -->`,
      { exits: exitTable },
      existingMap,
    ),
  );

  const cmdIndexRows = [];
  for (const cmd of cliContract.commands) {
    const rel = `reference/cli/${cmd.name}.md`;
    const optRows =
      cmd.options.length > 0
        ? cmd.options.map((o) => {
            const def = o.default !== undefined ? `\`${JSON.stringify(o.default)}\`` : "unset";
            return `| \`${escapeCell(o.flags)}\` | ${o.group} | ${def} | ${escapeCell(clampText(o.description, 80))} |`;
          })
        : ["| *(none)* | — | — | Command-specific flags: none (accepts Global Options) |"];

    const subBlock =
      cmd.subcommands.length > 0
        ? "\n\n## Subcommands\n\n" +
          cmd.subcommands.map((s) => `- \`${s.usage}\`: ${s.summary}`).join("\n")
        : "";

    const metaLines = [
      `- **Usage:** \`cinecode ${cmd.name}${cmd.usage ? ` ${cmd.usage}` : ""}\``,
      `- **Category / Kind:** ${cmd.category} / ${cmd.kind} (outcome: ${cmd.outcome})`,
      `- **Aliases:** ${cmd.aliases.length > 0 ? cmd.aliases.map((a) => `\`${a}\``).join(", ") : "none"}`,
      `- **Reads:** ${cmd.contract.reads.join(", ") || "none"}`,
      `- **Writes:** ${cmd.contract.writes.join(", ") || "none"}`,
      `- **Machine Result Keys:** ${cmd.machineResultKeys.map((k) => `\`${k}\``).join(", ") || "none"}`,
      subBlock,
    ]
      .filter(Boolean)
      .join("\n");

    const makeOptsTable = (slice) =>
      ["| Flags | Group | Default | Description |", "| --- | --- | --- | --- |", ...slice].join("\n");

    const cmdMeta = {
      id: `reference-cli-${cmd.name}`,
      title: `cinecode ${cmd.name}`,
      description: cmd.summary,
      kind: "reference",
      contract: { type: "cli", target: cmd.name },
      stability: "stable",
      since: "1.0.0",
      deprecated: false,
      replaced_by: null,
      token_budget: HARD_MAX_LEAF_TOKENS,
      related: ["reference/cli/index.md", "reference/cli/global-options.md"],
    };

    const fullBody = [
      `# \`cinecode ${cmd.name}\``,
      "",
      cmd.summary,
      "",
      '<!-- GENERATED:START id="contract" -->',
      metaLines,
      "<!-- GENERATED:END -->",
      "",
      "## Options",
      "",
      '<!-- GENERATED:START id="options" -->',
      makeOptsTable(optRows),
      "<!-- GENERATED:END -->",
      "",
      "## Example",
      "",
      "```bash",
      cmd.examples[0] ?? `cinecode ${cmd.name}`,
      "```",
    ].join("\n");

    const freshSingle = buildReconciledPage(rel, cmdMeta, fullBody, { contract: metaLines, options: makeOptsTable(optRows) }, null);
    if (estimateTokens(freshSingle) <= SHARD_TRIGGER_TOKENS) {
      pages.set(rel, buildReconciledPage(rel, cmdMeta, fullBody, { contract: metaLines, options: makeOptsTable(optRows) }, existingMap));
    } else {
      const shards = splitRowsByTokenBudget(optRows, (slice, idx, total) => {
        const sRel = `reference/cli/${cmd.name}-options-${idx}.md`;
        const tbl = makeOptsTable(slice);
        return buildReconciledPage(
          sRel,
          { ...cmdMeta, id: `reference-cli-${cmd.name}-options-${idx}`, title: `cinecode ${cmd.name} options (${idx}/${total})` },
          `# \`cinecode ${cmd.name}\` Options (${idx}/${total})\n\n<!-- GENERATED:START id="options" -->\n${tbl}\n<!-- GENERATED:END -->`,
          { options: tbl },
          existingMap,
        );
      });
      const shardLinks = [];
      for (let i = 0; i < shards.length; i += 1) {
        const n = i + 1;
        const sRel = `reference/cli/${cmd.name}-options-${n}.md`;
        const tbl = makeOptsTable(shards[i]);
        pages.set(
          sRel,
          buildReconciledPage(
            sRel,
            {
              ...cmdMeta,
              id: `reference-cli-${cmd.name}-options-${n}`,
              title: `cinecode ${cmd.name} options (${n}/${shards.length})`,
              related: [rel],
            },
            `# \`cinecode ${cmd.name}\` Options (${n}/${shards.length})\n\n<!-- GENERATED:START id="options" -->\n${tbl}\n<!-- GENERATED:END -->`,
            { options: tbl },
            existingMap,
          ),
        );
        shardLinks.push(`- [Options Part ${n}](./${cmd.name}-options-${n}.md) (${shards[i].length} flags)`);
      }
      const shardedList = shardLinks.join("\n");
      const baseBody = [
        `# \`cinecode ${cmd.name}\``,
        "",
        cmd.summary,
        "",
        '<!-- GENERATED:START id="contract" -->',
        metaLines,
        "<!-- GENERATED:END -->",
        "",
        "## Option Shards",
        "",
        '<!-- GENERATED:START id="options" -->',
        shardedList,
        "<!-- GENERATED:END -->",
        "",
        "## Example",
        "",
        "```bash",
        cmd.examples[0] ?? `cinecode ${cmd.name}`,
        "```",
      ].join("\n");
      pages.set(
        rel,
        buildReconciledPage(
          rel,
          { ...cmdMeta, kind: "index", token_budget: INDEX_MAX_TOKENS },
          baseBody,
          { contract: metaLines, options: shardedList },
          existingMap,
        ),
      );
    }

    cmdIndexRows.push(
      `| [\`${cmd.name}\`](./${cmd.name}.md) | ${cmd.category} | ${escapeCell(clampText(cmd.summary, 64))} |`,
    );
  }

  const cliIndexTable = ["| Command | Category | Summary |", "| --- | --- | --- |", ...cmdIndexRows].join("\n");
  pages.set(
    "reference/cli/index.md",
    buildReconciledPage(
      "reference/cli/index.md",
      {
        id: "reference-cli-index",
        title: "CLI Reference",
        description: "All canonical cinecode CLI commands, global flags, and exit codes.",
        kind: "index",
        contract: { type: "cli-index", target: "COMMANDS" },
        stability: "stable",
        since: "1.0.0",
        deprecated: false,
        replaced_by: null,
        token_budget: INDEX_MAX_TOKENS,
        related: ["reference/cli/global-options.md", "reference/cli/exit-codes.md"],
      },
      [
        "# CLI Reference",
        "",
        "Shared contracts: [Global Options](./global-options.md) · [Exit Codes](./exit-codes.md)",
        "",
        '<!-- GENERATED:START id="commands" -->',
        cliIndexTable,
        "<!-- GENERATED:END -->",
      ].join("\n"),
      { commands: cliIndexTable },
      existingMap,
    ),
  );

  return pages;
}
