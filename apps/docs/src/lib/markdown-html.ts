import path from "node:path";
import { slugifyHeading } from "@/lib/docs-corpus";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function resolveDocHref(rawHref: string, currentRelPath: string): string {
  if (/^(https?:|mailto:|#)/.test(rawHref)) return rawHref;
  const [targetPath, hash] = rawHref.split("#");
  if (!targetPath) return rawHref;
  const dir = path.posix.dirname(currentRelPath);
  const resolved = path.posix.normalize(dir === "." ? targetPath : path.posix.join(dir, targetPath));
  if (resolved.endsWith(".txt")) return `/docs/${resolved}`;
  const clean = resolved.replace(/\/index\.md$/, "").replace(/\.md$/, "");
  const base = clean === "index" || clean === "" ? "/docs" : `/docs/${clean}`;
  return hash ? `${base}#${hash}` : base;
}

const TOKEN = "\u0000";

function renderInline(text: string, currentRelPath: string): string {
  const codeSpans: string[] = [];
  let tokenized = text.replace(/`([^`]+)`/g, (_, code: string) => {
    const id = codeSpans.length;
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `${TOKEN}${id}${TOKEN}`;
  });

  tokenized = escapeHtml(tokenized);
  tokenized = tokenized.replace(/\[([^\]]+)\]\(([^) ]+)\)/g, (_, label: string, href: string) => {
    const nextHref = resolveDocHref(href.trim(), currentRelPath);
    const external = /^https?:/.test(nextHref);
    const attrs = external ? ' target="_blank" rel="noreferrer"' : "";
    return `<a href="${escapeHtml(nextHref)}"${attrs}>${label}</a>`;
  });
  tokenized = tokenized.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  tokenized = tokenized.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  tokenized = tokenized.replace(new RegExp(`${TOKEN}(\\d+)${TOKEN}`, "g"), (_, index: string) => codeSpans[Number(index)] ?? "");
  return tokenized;
}

interface HighlightRule {
  readonly pattern: RegExp;
  readonly kinds: readonly (string | null)[];
}

const RULES: Record<string, HighlightRule> = {
  ts: {
    pattern: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|export|from|const|let|var|function|return|async|await|type|interface|extends|implements|class|new|if|else|for|while|try|catch|throw|as|satisfies|readonly|true|false|null|undefined)\b|\b(\d+(?:\.\d+)?)\b/g,
    kinds: ["comment", "string", "keyword", "number"],
  },
  json: {
    pattern: /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)\b/g,
    kinds: ["key", "value", "keyword", "number"],
  },
  bash: {
    pattern: /(#[^\n]*)|("(?:[^"\\]|\\.)*"|'[^']*')|(\s--?[A-Za-z][\w-]*)|(\$[A-Za-z_]\w*)/g,
    kinds: ["comment", "string", "flag", "flag"],
  },
};

function ruleFor(lang: string): HighlightRule | null {
  if (lang === "ts" || lang === "tsx" || lang === "typescript" || lang === "js" || lang === "javascript" || lang === "jsx") {
    return RULES.ts!;
  }
  if (lang === "json" || lang === "jsonc") return RULES.json!;
  if (lang === "bash" || lang === "sh" || lang === "shell" || lang === "console" || lang === "zsh") return RULES.bash!;
  return null;
}

export function highlightCode(code: string, lang: string): string {
  const rule = ruleFor(lang);
  if (!rule) return escapeHtml(code);
  const out: string[] = [];
  let last = 0;
  for (const match of code.matchAll(rule.pattern)) {
    const start = match.index ?? 0;
    out.push(escapeHtml(code.slice(last, start)));
    let kind: string | null = null;
    for (let group = 0; group < rule.kinds.length; group += 1) {
      if (match[group + 1] !== undefined) {
        kind = rule.kinds[group] ?? null;
        if (lang === "json" && group === 0) kind = match[2] !== undefined ? "key" : "string";
        break;
      }
    }
    out.push(kind ? `<span class="tok-${kind}">${escapeHtml(match[0])}</span>` : escapeHtml(match[0]));
    last = start + match[0].length;
  }
  out.push(escapeHtml(code.slice(last)));
  return out.join("");
}

function splitTableCells(rowLine: string): string[] {
  const trimmed = rowLine.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  for (let index = 0; index < trimmed.length; index += 1) {
    if (trimmed[index] === "\\" && trimmed[index + 1] === "|") {
      current += "|";
      index += 1;
    } else if (trimmed[index] === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += trimmed[index];
    }
  }
  cells.push(current.trim());
  return cells;
}

export function renderMarkdownToHtml(markdown: string, currentRelPath: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let index = 0;
  let skippedTitle = false;

  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (!skippedTitle && /^#\s+/.test(line)) {
      skippedTitle = true;
      index += 1;
      continue;
    }

    const fence = line.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fence) {
      const lang = fence[1] || "text";
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index]!)) {
        codeLines.push(lines[index]!);
        index += 1;
      }
      index += 1;
      out.push(
        `<div class="code-block"><div class="code-bar"><span>${escapeHtml(lang)}</span><button type="button" data-copy-code>Copy</button></div><pre><code data-lang="${escapeHtml(lang)}">${highlightCode(codeLines.join("\n"), lang)}</code></pre></div>`,
      );
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1]!.length;
      const rawText = heading[2]!;
      const id = slugifyHeading(rawText);
      const content = renderInline(rawText, currentRelPath);
      out.push(
        `<h${level} id="${escapeHtml(id)}"><span>${content}</span><a class="heading-anchor" href="#${escapeHtml(id)}" aria-label="Link to this section">#</a></h${level}>`,
      );
      index += 1;
      continue;
    }

    if (/^---+\s*$/.test(line.trim())) {
      out.push("<hr />");
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index]!)) {
        quoteLines.push(lines[index]!.replace(/^>\s?/, ""));
        index += 1;
      }
      out.push(`<blockquote><p>${renderInline(quoteLines.join(" "), currentRelPath)}</p></blockquote>`);
      continue;
    }

    if (line.trim().startsWith("|") && index + 1 < lines.length && /^\|\s*[-:| ]+\|\s*$/.test(lines[index + 1]!.trim())) {
      const headers = splitTableCells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index]!.trim().startsWith("|")) {
        rows.push(splitTableCells(lines[index]!));
        index += 1;
      }
      const head = headers
        .map((cell) => `<th>${renderInline(cell, currentRelPath)}</th>`)
        .join("");
      const body = rows
        .map((row) => {
          const cells = row.map((cell) => `<td>${renderInline(cell, currentRelPath)}</td>`).join("");
          return `<tr>${cells}</tr>`;
        })
        .join("");
      out.push(`<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`);
      continue;
    }

    if (/^[-*]\s+/.test(line.trimStart())) {
      const items: string[] = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index]!.trimStart())) {
        items.push(`<li>${renderInline(lines[index]!.trimStart().replace(/^[-*]\s+/, ""), currentRelPath)}</li>`);
        index += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(line.trimStart())) {
      const items: string[] = [];
      while (index < lines.length && /^\d+\.\s+/.test(lines[index]!.trimStart())) {
        items.push(`<li>${renderInline(lines[index]!.trimStart().replace(/^\d+\.\s+/, ""), currentRelPath)}</li>`);
        index += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    const paragraphLines: string[] = [];
    while (
      index < lines.length &&
      lines[index]!.trim() !== "" &&
      !/^(#{1,6}\s|```|>\s?|\||[-*]\s|\d+\.\s|---+\s*$)/.test(lines[index]!.trimStart())
    ) {
      paragraphLines.push(lines[index]!.trim());
      index += 1;
    }
    if (paragraphLines.length > 0) {
      out.push(`<p>${renderInline(paragraphLines.join(" "), currentRelPath)}</p>`);
    } else {
      index += 1;
    }
  }

  return out.join("\n");
}
