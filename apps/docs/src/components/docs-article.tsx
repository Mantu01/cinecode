import Link from "next/link";
import { Fragment } from "react";
import { Badge } from "@cinecode/ui/components/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@cinecode/ui/components/breadcrumb";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { ReadingProgress } from "@/components/reading-progress";
import { Toc } from "@/components/toc";
import {
  getBreadcrumbs,
  getHeadings,
  getPrevNext,
  getRelatedDocs,
  type DocPage,
} from "@/lib/docs-corpus";
import { renderMarkdownToHtml } from "@/lib/markdown-html";

function Breadcrumbs({ relPath }: { readonly relPath: string }) {
  const crumbs = getBreadcrumbs(relPath);
  if (crumbs.length === 0) return null;
  return (
    <Breadcrumb className="doc-breadcrumbs">
      <BreadcrumbList>
        {crumbs.map((crumb, index) => (
          <Fragment key={`${crumb.relPath}-${index}`}>
            <BreadcrumbItem>
              {crumb.href ? (
                <BreadcrumbLink render={<Link prefetch={false} href={crumb.href} />}>{crumb.title}</BreadcrumbLink>
              ) : (
                <span>{crumb.title}</span>
              )}
            </BreadcrumbItem>
            {index < crumbs.length - 1 && <BreadcrumbSeparator />}
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function Pager({ relPath }: { readonly relPath: string }) {
  const { prev, next } = getPrevNext(relPath);
  if (!prev && !next) return null;
  return (
    <nav className="doc-pager" aria-label="Documentation pagination">
      {prev ? (
        <Link prefetch={false} className="doc-pager-link doc-pager-prev" href={prev.href}>
          <ArrowLeft aria-hidden />
          <span>
            <span className="doc-pager-label">Previous</span>
            <span className="doc-pager-title">{prev.title}</span>
          </span>
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link prefetch={false} className="doc-pager-link doc-pager-next" href={next.href}>
          <span>
            <span className="doc-pager-label">Next</span>
            <span className="doc-pager-title">{next.title}</span>
          </span>
          <ArrowRight aria-hidden />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

function Related({ relPaths }: { readonly relPaths: readonly string[] }) {
  const docs = getRelatedDocs(relPaths);
  if (docs.length === 0) return null;
  return (
    <section className="doc-related" aria-labelledby="related-heading">
      <h2 id="related-heading">Related</h2>
      <ul>
        {docs.map((doc) => (
          <li key={doc.relPath}>
            <Link prefetch={false} href={doc.href}>
              <span>{doc.title}</span>
              <ArrowUpRight aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function trimIntro(body: string, description: string): string {
  const lines = body.split("\n");
  let index = 0;
  while (index < lines.length && !lines[index]!.trim()) index += 1;
  if (lines[index]?.startsWith("# ")) {
    index += 1;
    while (index < lines.length && !lines[index]!.trim()) index += 1;
  }
  if (description && lines[index]?.trim() === description.trim()) {
    index += 1;
    while (index < lines.length && !lines[index]!.trim()) index += 1;
    return lines.slice(index).join("\n");
  }
  return body;
}

export function DocsArticle({ page }: { readonly page: DocPage }) {
  const body = trimIntro(page.body, page.frontmatter.description);
  const html = renderMarkdownToHtml(body, page.relPath);
  const headings = getHeadings(body);
  const rawHref = `/raw/${page.relPath}`;

  return (
    <div className="doc-page" id="top">
      <ReadingProgress />
      <div className="doc-layout">
        <article className="doc-article">
          <Breadcrumbs relPath={page.relPath} />
          <header className="doc-header">
            <h1>{page.frontmatter.title}</h1>
            {page.frontmatter.description && <p className="doc-description">{page.frontmatter.description}</p>}
            <div className="doc-meta">
              <Badge variant="outline">{page.frontmatter.stability}</Badge>
              <span>since {page.frontmatter.since}</span>
              <a href={rawHref}>
                <span>Markdown</span>
                <ArrowUpRight aria-hidden />
              </a>
            </div>
          </header>
          <div className="doc-prose" dangerouslySetInnerHTML={{ __html: html }} />
          <Related relPaths={page.frontmatter.related} />
          <Pager relPath={page.relPath} />
        </article>
        <aside className="toc-rail">
          <Toc headings={headings} />
        </aside>
      </div>
    </div>
  );
}
