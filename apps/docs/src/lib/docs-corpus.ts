import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface DocFrontmatter {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: string;
  readonly stability: string;
  readonly since: string;
  readonly deprecated: boolean | string;
  readonly replaced_by: string | null;
  readonly related: readonly string[];
}

export interface DocPage {
  readonly relPath: string;
  readonly slug: readonly string[];
  readonly frontmatter: DocFrontmatter;
  readonly strippedMarkdown: string;
  readonly body: string;
}

const LEGACY_SKIP = new Set(["config-reference.md", "config-inventory.md", "command-reference.md"]);

export function resolveDocsRoot(): string {
  for (const candidate of [
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "../../docs"),
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "docs"),
    path.resolve(/*turbopackIgnore: true*/ process.cwd(), "../docs"),
  ]) {
    if (existsSync(/*turbopackIgnore: true*/ path.join(candidate, "index.md"))) return candidate;
  }
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), "../../docs");
}

function walkDocs(dir: string, rootDir: string, ext: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkDocs(full, rootDir, ext, out);
    else if (entry.isFile() && entry.name.endsWith(ext)) {
      out.push(path.relative(rootDir, full).replaceAll("\\", "/"));
    }
  }
  return out.sort();
}

function stripGeneratedComments(text: string): string {
  return text
    .replace(/<!-- GENERATED:START(?:\s+id=["'][^"']+["'])?\s*-->\n?/g, "")
    .replace(/\n?<!-- GENERATED:END -->/g, "")
    .replace(/\n{3,}/g, "\n\n");
}

function parseScalar(raw: string): string | boolean | null {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null") return null;
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  return s;
}

function parseFrontmatterBlock(rawMarkdown: string): { frontmatter: DocFrontmatter; body: string } {
  const norm = rawMarkdown.replace(/\r\n/g, "\n");
  const defaults: DocFrontmatter = {
    id: "doc",
    title: "Cinecode Docs",
    description: "",
    kind: "guide",
    stability: "stable",
    since: "1.0.0",
    deprecated: false,
    replaced_by: null,
    related: [],
  };
  if (!norm.startsWith("---\n")) return { frontmatter: defaults, body: norm };
  const end = norm.indexOf("\n---\n", 4);
  if (end === -1) return { frontmatter: defaults, body: norm };

  const yaml = norm.slice(4, end);
  const body = norm.slice(end + 5).replace(/^\n+/, "");
  const record: Record<string, unknown> = {};
  let activeKey: string | null = null;

  for (const line of yaml.split("\n")) {
    const arr = line.match(/^\s{2}-\s+(.*)$/);
    if (arr && activeKey) {
      const prev = Array.isArray(record[activeKey]) ? (record[activeKey] as string[]) : [];
      prev.push(String(parseScalar(arr[1] ?? "")));
      record[activeKey] = prev;
      continue;
    }
    const kv = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (kv) {
      activeKey = kv[1]!;
      record[activeKey] = kv[2] === "" ? [] : parseScalar(kv[2]!);
    }
  }

  return {
    frontmatter: {
      id: String(record.id ?? defaults.id),
      title: String(record.title ?? defaults.title),
      description: String(record.description ?? ""),
      kind: String(record.kind ?? defaults.kind),
      stability: String(record.stability ?? defaults.stability),
      since: String(record.since ?? defaults.since),
      deprecated: (record.deprecated as boolean | string | undefined) ?? false,
      replaced_by: (record.replaced_by as string | null | undefined) ?? null,
      related: Array.isArray(record.related) ? (record.related as string[]) : [],
    },
    body,
  };
}

export function listDocRelPaths(): string[] {
  const root = resolveDocsRoot();
  return walkDocs(root, root, ".md").filter((rel) => !LEGACY_SKIP.has(rel));
}

export function listStaticDocSlugs(): string[][] {
  const slugs: string[][] = [];
  const seen = new Set<string>();
  for (const rel of listDocRelPaths()) {
    if (rel === "index.md") continue;
    const noExt = rel.replace(/\.md$/, "");
    const parts = noExt.split("/");
    const key1 = parts.join("/");
    if (!seen.has(key1)) {
      seen.add(key1);
      slugs.push(parts);
    }
    if (rel.endsWith("/index.md")) {
      const dirParts = parts.slice(0, -1);
      const key2 = dirParts.join("/");
      if (dirParts.length > 0 && !seen.has(key2)) {
        seen.add(key2);
        slugs.push(dirParts);
      }
    }
  }
  return slugs;
}

export function resolveRelPathFromSlug(slug: readonly string[] = []): string | null {
  const root = resolveDocsRoot();
  const clean = slug.map((s) => s.replace(/\.md$/, "")).filter(Boolean);
  const candidates =
    clean.length === 0
      ? ["index.md"]
      : [`${clean.join("/")}.md`, `${clean.join("/")}/index.md`];

  for (const rel of candidates) {
    const abs = path.resolve(/*turbopackIgnore: true*/ root, rel);
    if (!abs.startsWith(path.resolve(/*turbopackIgnore: true*/ root))) continue;
    if (existsSync(/*turbopackIgnore: true*/ abs)) return rel;
  }
  return null;
}

export function loadDocPage(slug: readonly string[] = []): DocPage | null {
  const relPath = resolveRelPathFromSlug(slug);
  if (!relPath) return null;
  const root = resolveDocsRoot();
  const raw = readFileSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ root, relPath), "utf8");
  const strippedMarkdown = stripGeneratedComments(raw);
  const { frontmatter, body } = parseFrontmatterBlock(strippedMarkdown);
  return {
    relPath,
    slug: relPath.replace(/\.md$/, "").split("/"),
    frontmatter,
    strippedMarkdown,
    body,
  };
}

export function loadLlmsText(fileName = "llms.txt"): string | null {
  const root = resolveDocsRoot();
  const safeName = path.basename(fileName);
  if (!/^llms(-[a-z0-9-]+)?\.txt$/.test(safeName)) return null;
  const target = path.join(/*turbopackIgnore: true*/ root, safeName);
  return existsSync(/*turbopackIgnore: true*/ target) ? readFileSync(/*turbopackIgnore: true*/ target, "utf8") : null;
}

export function buildLlmsFullText(): string {
  const root = resolveDocsRoot();
  const files = listDocRelPaths();
  const chunks: string[] = [];
  for (const rel of files) {
    const raw = stripGeneratedComments(readFileSync(/*turbopackIgnore: true*/ path.join(root, rel), "utf8"));
    const { body } = parseFrontmatterBlock(raw);
    chunks.push(`<!-- FILE: ${rel} -->\n\n${body.trim()}`);
  }
  return `${chunks.join("\n\n---\n\n")}\n`;
}

export function getNavSections(): Array<{ title: string; href: string }> {
  return [
    { title: "Router", href: "/docs" },
    { title: "Getting Started", href: "/docs/getting-started" },
    { title: "Guides", href: "/docs/guides" },
    { title: "API Reference", href: "/docs/reference/api" },
    { title: "CLI Reference", href: "/docs/reference/cli" },
    { title: "Config Reference", href: "/docs/reference/config" },
    { title: "Schemas", href: "/docs/reference/schemas" },
    { title: "Architecture", href: "/docs/architecture" },
    { title: "Error Codes", href: "/docs/messages" },
  ];
}
