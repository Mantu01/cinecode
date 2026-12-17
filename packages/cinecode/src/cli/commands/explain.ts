import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { categorizeError, createError, ErrorCode, ErrorMessages, FIX_HINTS } from "../../errors/index.js";
import { runReport } from "../output/run-report.js";
import { renderTable } from "../output/table.js";
import { exitCodeForError } from "../../errors/exit-codes.js";

export interface ExplainCommandOptions {
  readonly list?: boolean;
  readonly verbose?: boolean;
}

export interface ExplainTopicEntry {
  readonly title: string;
  readonly path: string;
  readonly description: string;
}

const here = dirname(fileURLToPath(import.meta.url));

/** Resolves the package-embedded dist/docs directory, falling back to repo docs/. */
export function resolveDocsRoot(startDir = here): string | null {
  let current = resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    const distDocs = resolve(current, "dist", "docs");
    if (existsSync(resolve(distDocs, "index.md"))) return distDocs;
    if (basename(current) === "dist" && existsSync(resolve(current, "docs", "index.md"))) {
      return resolve(current, "docs");
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  current = resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    const fallbackDocs = resolve(current, "docs");
    if (existsSync(resolve(fallbackDocs, "index.md"))) return fallbackDocs;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function loadLlmsTopics(docsRoot: string | null): ExplainTopicEntry[] {
  if (!docsRoot || !existsSync(docsRoot)) return [];
  const entries = new Map<string, ExplainTopicEntry>();
  const files = readdirSync(docsRoot)
    .filter((name) => name === "llms.txt" || /^llms-[a-z0-9-]+\.txt$/.test(name))
    .sort();
  for (const file of files) {
    const raw = readFileSync(resolve(docsRoot, file), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^- \[([^\]]+)\]\(([^)]+)\)(?::\s*(.*))?$/);
      if (!match) continue;
      const docPath = match[2]!.trim();
      if (!docPath.endsWith(".md") || entries.has(docPath)) continue;
      entries.set(docPath, {
        title: match[1]!.trim(),
        path: docPath,
        description: (match[3] ?? "").trim(),
      });
    }
  }
  return [...entries.values()];
}

function findTopicMatch(topics: readonly ExplainTopicEntry[], query: string): ExplainTopicEntry | undefined {
  const q = query.trim().toLowerCase().replace(/^\/+/, "");
  const noMd = q.replace(/\.md$/, "");
  return (
    topics.find((t) => t.path.toLowerCase() === q || t.path.toLowerCase().replace(/\.md$/, "") === noMd) ??
    topics.find((t) => basename(t.path, ".md").toLowerCase() === noMd || t.title.toLowerCase() === q) ??
    topics.find((t) => t.path.toLowerCase().includes(noMd) || t.title.toLowerCase().includes(q))
  );
}

function parseExplainArgs(
  codeOrTopicOrOpts?: string | ExplainCommandOptions,
  maybeOpts?: ExplainCommandOptions,
): { target?: string; options: ExplainCommandOptions } {
  if (typeof codeOrTopicOrOpts === "object" && codeOrTopicOrOpts !== null) {
    return { target: undefined, options: codeOrTopicOrOpts };
  }
  return { target: codeOrTopicOrOpts, options: maybeOpts ?? {} };
}

export async function explainCommand(
  codeOrTopicOrOpts?: string | ExplainCommandOptions,
  maybeOpts?: ExplainCommandOptions,
): Promise<void> {
  const { target, options } = parseExplainArgs(codeOrTopicOrOpts, maybeOpts);
  const docsRoot = resolveDocsRoot();

  if (options.list) {
    const errors = Object.entries(ErrorMessages).map(([code, message]) => ({
      code,
      category: categorizeError(code),
      exitCode: exitCodeForError(code),
      message,
      docs: `messages/${code.toLowerCase()}.md`,
    }));
    const topics = loadLlmsTopics(docsRoot).filter((t) => !t.path.startsWith("messages/"));
    runReport.result({ mode: "list", docsRoot: docsRoot ?? undefined, errors, topics });
    if (!runReport.isMachine()) {
      runReport.diagnostic(`Documentation topics (${topics.length}):`);
      runReport.diagnostic(renderTable(topics.map((topic) => [topic.title, topic.path])));
      runReport.diagnostic(`\nError codes (${errors.length}):`);
      runReport.diagnostic(renderTable(
        errors.map((entry) => [entry.code, entry.category, `exit ${entry.exitCode}`, entry.message]),
        { headers: ["CODE", "CATEGORY", "EXIT", "MESSAGE"], separator: true },
      ));
    }
    return;
  }

  if (!target || !target.trim()) {
    throw createError(ErrorCode.CC0001, {
      reason: "explain requires an error code or topic (e.g. cinecode explain CC4012 or cinecode explain --list)",
    });
  }

  const normalized = target.trim().toUpperCase();
  if (/^CC\d{4}$/.test(normalized)) {
    const message = (ErrorMessages as Record<string, string>)[normalized];
    if (!message) {
      throw createError(ErrorCode.CC1014, {
        kind: "error code",
        name: target,
        available: "a valid CCxxxx error code (run `cinecode explain --list`)",
      });
    }
    const fixHint = (FIX_HINTS as Record<string, string>)[normalized] ?? "Check the error code reference for details.";
    const docs = `messages/${normalized.toLowerCase()}.md`;
    const resolvedDocPath = docsRoot ? resolve(docsRoot, docs) : undefined;
    const docsPath = resolvedDocPath && existsSync(resolvedDocPath) ? resolvedDocPath : undefined;
    const content = options.verbose && docsPath ? readFileSync(docsPath, "utf8") : undefined;

    runReport.result({
      code: normalized,
      message,
      fixHint,
      category: categorizeError(normalized),
      exitCode: exitCodeForError(normalized),
      docs,
      ...(docsPath ? { docsPath } : {}),
      ...(content ? { content } : {}),
    });
    if (!runReport.isMachine()) {
      runReport.diagnostic(`error[${normalized}]: ${message}`);
      runReport.diagnostic(`  hint: ${fixHint}`);
      runReport.diagnostic(`  docs: ${docsPath ?? docs}`);
      if (content) runReport.diagnostic(`\n${content}`);
    }
    return;
  }

  const topics = loadLlmsTopics(docsRoot);
  const matched = findTopicMatch(topics, target);
  if (!matched || !docsRoot) {
    throw createError(ErrorCode.CC1014, {
      kind: "topic or error code",
      name: target,
      available: "a CCxxxx error code or documented topic (run `cinecode explain --list`)",
    });
  }

  const fullPath = resolve(docsRoot, matched.path);
  const content = existsSync(fullPath) ? readFileSync(fullPath, "utf8") : "";
  runReport.result({
    topic: matched.path,
    title: matched.title,
    docs: matched.path,
    docsPath: fullPath,
    content,
  });
  if (!runReport.isMachine()) {
    runReport.diagnostic(`${matched.title} (${fullPath})`);
    if (content) runReport.diagnostic(`\n${content}`);
  }
}
