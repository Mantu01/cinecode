import Link from "next/link";
import type { DocPage } from "@/lib/docs-corpus";
import { getNavSections } from "@/lib/docs-corpus";
import { renderMarkdownToHtml } from "@/lib/markdown-html";

export function DocsArticle({ page }: { readonly page: DocPage }) {
  const html = renderMarkdownToHtml(page.body, page.relPath);
  const rawHref = `/docs/${page.relPath}`;
  const sections = getNavSections();

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-10 md:grid-cols-[220px_1fr]">
      <aside className="space-y-4 border-b border-zinc-200 pb-6 md:border-b-0 md:border-r md:pr-6 dark:border-zinc-800">
        <Link href="/" className="block text-sm font-bold tracking-tight">
          Cinecode Docs
        </Link>
        <nav className="flex flex-col gap-1.5 text-sm">
          {sections.map((s) => (
            <Link key={s.href} href={s.href} className="rounded px-2 py-1 text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900">
              {s.title}
            </Link>
          ))}
        </nav>
        <div className="border-t border-zinc-200 pt-4 text-xs text-zinc-500 dark:border-zinc-800 space-y-1">
          <a href="/docs/llms.txt" className="block hover:underline">
            llms.txt
          </a>
          <a href="/docs/llms-full.txt" className="block hover:underline">
            llms-full.txt
          </a>
          <a href={rawHref} className="block hover:underline">
            Raw Markdown (.md)
          </a>
        </div>
      </aside>

      <article className="min-w-0">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono dark:bg-zinc-900">{page.frontmatter.kind}</span>
          <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono dark:bg-zinc-900">{page.frontmatter.stability}</span>
          <span>since {page.frontmatter.since}</span>
          <span>·</span>
          <a href={rawHref} className="underline">
            {page.relPath}
          </a>
        </div>
        <div className="max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
      </article>
    </div>
  );
}
