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

export interface DocMeta {
  readonly title: string;
  readonly description: string;
  readonly relPath: string;
  readonly href: string;
  readonly kind: string;
}

export interface NavNode extends DocMeta {
  readonly children: readonly NavNode[];
}

export interface Heading {
  readonly id: string;
  readonly text: string;
  readonly level: number;
}

export interface SearchEntry extends DocMeta {
  readonly section: string;
}

export interface HomeSection extends DocMeta {
  readonly count: number;
}

const LEGACY_SKIP = new Set(["config-reference.md", "config-inventory.md", "command-reference.md"]);
const TOP_ORDER = ["getting-started", "guides", "reference", "architecture", "messages"] as const;
const TOP_LABELS: Record<string, string> = { messages: "Error Codes", reference: "Reference" };
const INDEX_LABELS: Record<string, string> = { "messages/index.md": "Error Codes", "reference/index.md": "Reference" };

let docsRootCache: string | null = null;
let relPathsCache: string[] | null = null;
let navCache: NavNode[] | null = null;
let flatCache: DocMeta[] | null = null;
const metaCache = new Map<string, DocFrontmatter>();
const rawCache = new Map<string, string>();

export function resolveDocsRoot(): string {
  if (docsRootCache) return docsRootCache;
  for (const candidate of [
    path.resolve(process.cwd(), "../../docs"),
    path.resolve(process.cwd(), "docs"),
    path.resolve(process.cwd(), "../docs"),
  ]) {
    if (existsSync(path.join(candidate, "index.md"))) {
      docsRootCache = candidate;
      return candidate;
    }
  }
  docsRootCache = path.resolve(process.cwd(), "../../docs");
  return docsRootCache;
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
  if (relPathsCache) return relPathsCache;
  const root = resolveDocsRoot();
  relPathsCache = walkDocs(root, root, ".md").filter((rel) => !LEGACY_SKIP.has(rel));
  return relPathsCache;
}

function readDocRaw(relPath: string): string {
  const cached = rawCache.get(relPath);
  if (cached !== undefined) return cached;
  const raw = readFileSync(path.join(resolveDocsRoot(), relPath), "utf8");
  rawCache.set(relPath, raw);
  return raw;
}

function getFrontmatter(relPath: string): DocFrontmatter {
  const cached = metaCache.get(relPath);
  if (cached) return cached;
  if (!existsSync(path.join(resolveDocsRoot(), relPath))) return parseFrontmatterBlock("").frontmatter;
  const { frontmatter } = parseFrontmatterBlock(stripGeneratedComments(readDocRaw(relPath)));
  metaCache.set(relPath, frontmatter);
  return frontmatter;
}

function humanize(segment: string): string {
  return segment
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function hrefFor(relPath: string): string {
  const clean = relPath.replace(/\/index\.md$/, "").replace(/\.md$/, "");
  return clean === "index" || clean === "" ? "/docs" : `/docs/${clean}`;
}

function toMeta(relPath: string): DocMeta {
  const frontmatter = getFrontmatter(relPath);
  return {
    title: frontmatter.title,
    description: frontmatter.description,
    relPath,
    href: hrefFor(relPath),
    kind: frontmatter.kind,
  };
}

export function listStaticDocSlugs(): string[][] {
  const slugs: string[][] = [];
  const seen = new Set<string>();
  for (const rel of listDocRelPaths()) {
    if (rel === "index.md") continue;
    const parts = rel.replace(/\.md$/, "").split("/");
    const slug = parts[parts.length - 1] === "index" ? parts.slice(0, -1) : parts;
    const key = slug.join("/");
    if (slug.length > 0 && !seen.has(key)) {
      seen.add(key);
      slugs.push(slug);
    }
  }
  return slugs;
}

export function resolveRelPathFromSlug(slug: readonly string[] = []): string | null {
  const root = resolveDocsRoot();
  const clean = slug.map((s) => s.replace(/\.md$/, "")).filter(Boolean);
  const candidates = clean.length === 0 ? ["index.md"] : [`${clean.join("/")}.md`, `${clean.join("/")}/index.md`];

  for (const rel of candidates) {
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(path.resolve(root))) continue;
    if (existsSync(abs)) return rel;
  }
  return null;
}

export function loadDocPage(slug: readonly string[] = []): DocPage | null {
  const relPath = resolveRelPathFromSlug(slug);
  if (!relPath) return null;
  const strippedMarkdown = stripGeneratedComments(readDocRaw(relPath));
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
  const target = path.join(root, safeName);
  return existsSync(target) ? readFileSync(target, "utf8") : null;
}

export function buildLlmsFullText(): string {
  const root = resolveDocsRoot();
  const chunks: string[] = [];
  for (const rel of listDocRelPaths()) {
    const raw = stripGeneratedComments(readFileSync(path.join(root, rel), "utf8"));
    const { body } = parseFrontmatterBlock(raw);
    chunks.push(`<!-- FILE: ${rel} -->\n\n${body.trim()}`);
  }
  return `${chunks.join("\n\n---\n\n")}\n`;
}

function buildDirectory(relDir: string): NavNode | null {
  const indexRel = relDir ? `${relDir}/index.md` : "index.md";
  const hasIndex = existsSync(path.join(resolveDocsRoot(), indexRel));
  if (!hasIndex && !relDir) return null;
  const segment = relDir.split("/").pop() ?? relDir;
  const meta = hasIndex
    ? toMeta(indexRel)
    : {
        title: humanize(segment),
        description: "",
        relPath: indexRel,
        href: `/docs/${relDir}`,
        kind: "group",
      };

  const rels = listDocRelPaths();
  const prefix = relDir ? `${relDir}/` : "";
  const files = rels
    .filter((rel) => rel.startsWith(prefix) && !rel.slice(prefix.length).includes("/"))
    .filter((rel) => rel !== indexRel);
  const dirs = [
    ...new Set(
      rels
        .filter((rel) => rel.startsWith(prefix))
        .map((rel) => rel.slice(prefix.length).split("/")[0])
        .filter((name, index, all) => name !== undefined && all.indexOf(name) === index),
    ),
  ].filter((name) => !name.endsWith(".md"));

  const children: NavNode[] = [
    ...files.map((rel) => ({ ...toMeta(rel), children: [] })),
    ...dirs.map((name) => buildDirectory(relDir ? `${relDir}/${name}` : name)).filter((node): node is NavNode => node !== null),
  ];

  return {
    ...meta,
    title: TOP_LABELS[relDir] ?? meta.title,
    children,
  };
}

export function getNavTree(): NavNode[] {
  if (navCache) return navCache;
  navCache = TOP_ORDER.map((dir) => buildDirectory(dir)).filter((node): node is NavNode => node !== null);
  return navCache;
}

function flatten(nodes: readonly NavNode[], out: DocMeta[] = []): DocMeta[] {
  for (const node of nodes) {
    if (node.kind !== "group") {
      out.push({ title: node.title, description: node.description, relPath: node.relPath, href: node.href, kind: node.kind });
    }
    flatten(node.children, out);
  }
  return out;
}

export function getFlatDocs(): DocMeta[] {
  if (flatCache) return flatCache;
  flatCache = flatten(getNavTree());
  return flatCache;
}

export function getPrevNext(relPath: string): { prev: DocMeta | null; next: DocMeta | null } {
  const flat = getFlatDocs();
  const index = flat.findIndex((item) => item.relPath === relPath);
  if (index === -1) return { prev: null, next: null };
  return { prev: flat[index - 1] ?? null, next: flat[index + 1] ?? null };
}

export function getBreadcrumbs(relPath: string): DocMeta[] {
  if (relPath === "index.md") return [];
  const parts = relPath.replace(/\.md$/, "").split("/");
  const dirParts = parts.slice(0, -1).filter((part) => part !== "index");
  const crumbs: DocMeta[] = [{ title: "Documentation", description: "", relPath: "index.md", href: "/docs", kind: "index" }];
  for (let index = 0; index < dirParts.length; index += 1) {
    const relDir = dirParts.slice(0, index + 1).join("/");
    const indexRel = `${relDir}/index.md`;
    const exists = existsSync(path.join(resolveDocsRoot(), indexRel));
    const segment = dirParts[index]!;
    crumbs.push({
      title: exists ? (INDEX_LABELS[indexRel] ?? getFrontmatter(indexRel).title) : humanize(segment),
      description: "",
      relPath: indexRel,
      href: exists ? `/docs/${relDir}` : "",
      kind: exists ? "index" : "group",
    });
  }
  return crumbs;
}

export function getSectionTitle(relPath: string): string {
  const crumbs = getBreadcrumbs(relPath);
  return crumbs[crumbs.length - 1]?.title ?? "Documentation";
}

export function getRelatedDocs(relPaths: readonly string[]): DocMeta[] {
  return relPaths
    .filter((rel) => existsSync(path.join(resolveDocsRoot(), rel)))
    .map((rel) => toMeta(rel));
}

export function getHomeSections(): HomeSection[] {
  return getNavTree().map((node) => ({
    title: node.title,
    description: node.description,
    relPath: node.relPath,
    href: node.href,
    kind: node.kind,
    count: countDocs(node),
  }));
}

function countDocs(node: NavNode): number {
  const self = node.kind === "group" ? 0 : 1;
  return self + node.children.reduce((total, child) => total + countDocs(child), 0);
}

export function getSearchIndex(): SearchEntry[] {
  const flat = getFlatDocs();
  const seen = new Set<string>();
  const entries: SearchEntry[] = [];
  for (const item of flat) {
    if (seen.has(item.relPath)) continue;
    seen.add(item.relPath);
    const crumbs = getBreadcrumbs(item.relPath);
    entries.push({ ...item, section: crumbs[crumbs.length - 1]?.title ?? "Documentation" });
  }
  return entries;
}

export function getFeaturedDocs(): DocMeta[] {
  return ["getting-started/index.md", "guides/authoring-timelines.md", "reference/api/index.md", "reference/cli/render.md", "messages/index.md"]
    .map((rel) => toMeta(rel));
}

export function getErrorCodes(): DocMeta[] {
  return getNavTree()
    .find((node) => node.relPath === "messages/index.md")
    ?.children.map((child) => ({ title: child.title, description: child.description, relPath: child.relPath, href: child.href, kind: child.kind })) ?? [];
}

const headingPattern = /^(#{2,3})\s+(.+)$/gm;

export function getHeadings(markdown: string): Heading[] {
  const headings: Heading[] = [];
  for (const match of markdown.matchAll(headingPattern)) {
    const level = match[1]!.length;
    const text = match[2]!.replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();
    headings.push({ id: slugifyHeading(text), text, level });
  }
  return headings;
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}
