import path from "node:path";

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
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

function renderInline(text: string, currentRelPath: string): string {
  const codeSpans: string[] = [];
  let tokenized = text.replace(/`([^`]+)`/g, (_, code: string) => {
    const id = codeSpans.length;
    codeSpans.push(`<code class="rounded bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-[0.875em]">${escapeHtml(code)}</code>`);
    return `\u0000CODE${id}\u0000`;
  });

  tokenized = escapeHtml(tokenized);
  tokenized = tokenized.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, href: string) => {
    const nextHref = resolveDocHref(href.trim(), currentRelPath);
    const isExternal = /^https?:/.test(nextHref);
    const extra = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${escapeHtml(nextHref)}"${extra} class="underline decoration-zinc-400 underline-offset-4 hover:decoration-zinc-900 dark:hover:decoration-zinc-100">${label}</a>`;
  });
  tokenized = tokenized.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  tokenized = tokenized.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return tokenized.replace(/\u0000CODE(\d+)\u0000/g, (_, idx: string) => codeSpans[Number(idx)] ?? "");
}

function splitTableCells(rowLine: string): string[] {
  const trimmed = rowLine.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      cur += "|";
      i += 1;
    } else if (trimmed[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += trimmed[i];
    }
  }
  cells.push(cur.trim());
  return cells;
}

/** Renders stripped GFM markdown into clean semantic HTML without external runtime dependencies. */
export function renderMarkdownToHtml(markdown: string, currentRelPath: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fenceMatch = line.match(/^```([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || "text";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i]!)) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      i += 1;
      out.push(
        `<pre class="my-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-100"><code data-lang="${escapeHtml(lang)}">${escapeHtml(codeLines.join("\n"))}</code></pre>`,
      );
      continue;
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const rawText = headingMatch[2]!;
      const id = slugifyHeading(rawText);
      const cls =
        level === 1
          ? "mb-4 text-3xl font-bold tracking-tight"
          : level === 2
            ? "mt-8 mb-3 text-xl font-semibold border-b border-zinc-200 dark:border-zinc-800 pb-1"
            : "mt-6 mb-2 text-lg font-semibold";
      out.push(`<h${level} id="${escapeHtml(id)}" class="${cls}">${renderInline(rawText, currentRelPath)}</h${level}>`);
      i += 1;
      continue;
    }

    if (line.trimStart().startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trimStart().startsWith("> ")) {
        quoteLines.push(lines[i]!.trimStart().slice(2));
        i += 1;
      }
      out.push(
        `<blockquote class="my-4 border-l-4 border-amber-500/70 bg-amber-50/50 dark:bg-amber-950/30 px-4 py-2 text-sm">${renderInline(quoteLines.join(" "), currentRelPath)}</blockquote>`,
      );
      continue;
    }

    if (line.trim().startsWith("|") && i + 1 < lines.length && /^\|\s*[-:| ]+\|\s*$/.test(lines[i + 1]!.trim())) {
      const headers = splitTableCells(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        bodyRows.push(splitTableCells(lines[i]!));
        i += 1;
      }
      const th = headers.map((h) => `<th class="px-3 py-2 text-left font-semibold">${renderInline(h, currentRelPath)}</th>`).join("");
      const trs = bodyRows
        .map((row) => {
          const tds = row.map((c) => `<td class="border-t border-zinc-200 dark:border-zinc-800 px-3 py-2 align-top">${renderInline(c, currentRelPath)}</td>`).join("");
          return `<tr>${tds}</tr>`;
        })
        .join("");
      out.push(
        `<div class="my-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800"><table class="w-full text-sm"><thead class="bg-zinc-50 dark:bg-zinc-900"><tr>${th}</tr></thead><tbody>${trs}</tbody></table></div>`,
      );
      continue;
    }

    if (/^[-*]\s+/.test(line.trimStart())) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trimStart())) {
        items.push(`<li>${renderInline(lines[i]!.trimStart().replace(/^[-*]\s+/, ""), currentRelPath)}</li>`);
        i += 1;
      }
      out.push(`<ul class="my-3 list-disc space-y-1 pl-6">${items.join("")}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(line.trimStart())) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trimStart())) {
        items.push(`<li>${renderInline(lines[i]!.trimStart().replace(/^\d+\.\s+/, ""), currentRelPath)}</li>`);
        i += 1;
      }
      out.push(`<ol class="my-3 list-decimal space-y-1 pl-6">${items.join("")}</ol>`);
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !/^(#{1,6}\s|```|>\s|\||[-*]\s|\d+\.\s)/.test(lines[i]!.trimStart())
    ) {
      paraLines.push(lines[i]!.trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      out.push(`<p class="my-3 leading-7">${renderInline(paraLines.join(" "), currentRelPath)}</p>`);
    } else {
      i += 1;
    }
  }

  return out.join("\n");
}
