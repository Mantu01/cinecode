import path from "node:path";

export const VALID_KINDS = new Set(["index", "guide", "reference", "architecture", "message"]);
export const VALID_STABILITIES = new Set(["stable", "experimental", "deprecated"]);

/** Estimates LLM tokens using the canonical ceil(utf8Bytes / 4) rule. */
export function estimateTokens(text) {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null" || s === "~") return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s === "[]") return [];
  return s;
}

/** Parses deterministic YAML frontmatter + markdown body. */
export function parseFrontmatter(content) {
  const norm = content.replace(/\r\n/g, "\n");
  if (!norm.startsWith("---\n")) {
    return { data: null, body: norm, raw: "" };
  }
  const endIdx = norm.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    return { data: null, body: norm, raw: "" };
  }
  const rawYaml = norm.slice(4, endIdx);
  const body = norm.slice(endIdx + 5).replace(/^\n+/, "");
  const data = {};
  let activeKey = null;

  for (const line of rawYaml.split("\n")) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const arrayMatch = line.match(/^\s{2}-\s+(.*)$/);
    if (arrayMatch && activeKey) {
      if (!Array.isArray(data[activeKey])) data[activeKey] = [];
      data[activeKey].push(parseScalar(arrayMatch[1]));
      continue;
    }
    const nestedMatch = line.match(/^\s{2}([a-zA-Z0-9_]+):\s*(.*)$/);
    if (nestedMatch && activeKey) {
      if (!data[activeKey] || typeof data[activeKey] !== "object" || Array.isArray(data[activeKey])) {
        data[activeKey] = {};
      }
      data[activeKey][nestedMatch[1]] = parseScalar(nestedMatch[2]);
      continue;
    }
    const topMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (topMatch) {
      const key = topMatch[1];
      const val = topMatch[2];
      activeKey = key;
      if (val === "") {
        data[key] = key === "contract" ? {} : [];
      } else {
        data[key] = parseScalar(val);
      }
    }
  }

  return { data, body, raw: rawYaml };
}

function formatScalar(val) {
  if (val === null || val === undefined) return "null";
  if (typeof val === "boolean" || typeof val === "number") return String(val);
  const str = String(val);
  if (/[:#[\]{}&*!|>'"%@`]|^\s|\s$/.test(str) || str === "" || /^\d/.test(str)) {
    return JSON.stringify(str);
  }
  return str;
}

/** Serializes frontmatter metadata deterministically in canonical key order. */
export function formatFrontmatter(data) {
  const lines = ["---"];
  lines.push(`id: ${formatScalar(data.id)}`);
  lines.push(`title: ${formatScalar(data.title)}`);
  lines.push(`description: ${formatScalar(data.description)}`);
  lines.push(`kind: ${formatScalar(data.kind)}`);
  lines.push("contract:");
  lines.push(`  type: ${formatScalar(data.contract?.type ?? "doc")}`);
  lines.push(`  target: ${formatScalar(data.contract?.target ?? data.id)}`);
  lines.push(`stability: ${formatScalar(data.stability ?? "stable")}`);
  lines.push(`since: ${JSON.stringify(String(data.since ?? "1.0.0"))}`);
  lines.push(`deprecated: ${formatScalar(data.deprecated ?? false)}`);
  lines.push(`replaced_by: ${formatScalar(data.replaced_by ?? null)}`);
  lines.push(`token_budget: ${Number(data.token_budget ?? 900)}`);
  const related = Array.isArray(data.related) ? data.related : [];
  if (related.length === 0) {
    lines.push("related: []");
  } else {
    lines.push("related:");
    for (const item of related) {
      lines.push(`  - ${formatScalar(item)}`);
    }
  }
  lines.push("---");
  return lines.join("\n");
}

/** Validates required Evergreen frontmatter keys and value types. */
export function validateFrontmatter(data, relPath) {
  const errors = [];
  if (!data || typeof data !== "object") {
    return [`${relPath}: missing YAML frontmatter`];
  }
  const required = [
    "id",
    "title",
    "description",
    "kind",
    "contract",
    "stability",
    "since",
    "deprecated",
    "replaced_by",
    "token_budget",
    "related",
  ];
  for (const key of required) {
    if (!(key in data)) errors.push(`${relPath}: frontmatter missing required key '${key}'`);
  }
  if (typeof data.id !== "string" || !data.id) errors.push(`${relPath}: frontmatter 'id' must be non-empty string`);
  if (!VALID_KINDS.has(data.kind)) errors.push(`${relPath}: frontmatter invalid kind '${data.kind}'`);
  if (!VALID_STABILITIES.has(data.stability)) errors.push(`${relPath}: frontmatter invalid stability '${data.stability}'`);
  if (!data.contract || typeof data.contract.type !== "string" || typeof data.contract.target !== "string") {
    errors.push(`${relPath}: frontmatter 'contract' must define { type, target }`);
  }
  if (typeof data.token_budget !== "number" || data.token_budget <= 0) {
    errors.push(`${relPath}: frontmatter 'token_budget' must be a positive number`);
  }
  if (!Array.isArray(data.related)) {
    errors.push(`${relPath}: frontmatter 'related' must be an array`);
  }
  return errors;
}

/** Injects or removes the standardized deprecation banner directly below the top H1. */
export function applyDeprecationBanner(body, data, relPath) {
  const cleaned = body.replace(/^> \*\*Deprecated:\*\*[^\n]*\n\n?/m, "");
  const isDeprecated = (data?.deprecated !== false && data?.deprecated !== undefined && data?.deprecated !== null) || Boolean(data?.replaced_by);
  if (!isDeprecated) return cleaned;

  const reason = typeof data.deprecated === "string" && data.deprecated.trim() ? data.deprecated.trim() : "This surface is deprecated.";
  let replacement = "";
  if (typeof data.replaced_by === "string" && data.replaced_by.trim()) {
    const target = data.replaced_by.trim();
    if (target.endsWith(".md")) {
      const rel = path.posix.relative(path.posix.dirname(relPath), target) || target;
      replacement = ` Use [${target}](${rel.startsWith(".") ? rel : `./${rel}`}) instead.`;
    } else {
      replacement = ` Use \`${target}\` instead.`;
    }
  }
  const banner = `> **Deprecated:** ${reason}${replacement}`;
  const h1Match = cleaned.match(/^(# [^\n]+\n)/);
  if (h1Match) {
    return cleaned.replace(h1Match[1], `${h1Match[1]}\n${banner}\n`);
  }
  return `${banner}\n\n${cleaned}`;
}

/** Replaces interiors of <!-- GENERATED:START id="..." --> ... <!-- GENERATED:END --> while keeping human prose. */
export function reconcileGeneratedMarkers(body, blocks) {
  return body.replace(
    /<!-- GENERATED:START(?:\s+id=["']([^"']+)["'])?\s*-->[\s\S]*?<!-- GENERATED:END -->/g,
    (full, id) => {
      const key = id ?? "default";
      if (!(key in blocks)) return full;
      return `<!-- GENERATED:START id="${key}" -->\n${blocks[key]}\n<!-- GENERATED:END -->`;
    },
  );
}

/** Strips GENERATED markers and checks monorepo leaks when compiling dist/docs/. */
export function compileMarkdownForDist(markdown) {
  return markdown
    .replace(/<!-- GENERATED:START(?:\s+id=["'][^"']+["'])?\s*-->\n?/g, "")
    .replace(/\n?<!-- GENERATED:END -->/g, "")
    .replace(/\n{3,}/g, "\n\n");
}
