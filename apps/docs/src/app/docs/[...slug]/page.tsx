import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocsArticle } from "@/components/docs-article";
import { listStaticDocSlugs, loadDocPage } from "@/lib/docs-corpus";

export const dynamicParams = false;

export function generateStaticParams() {
  return listStaticDocSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { readonly params: Promise<{ slug: string[] }> }): Promise<Metadata> {
  const { slug } = await params;
  const page = loadDocPage(slug);
  if (!page) return {};
  return {
    title: page.frontmatter.title,
    description: page.frontmatter.description || undefined,
    alternates: { canonical: `/docs/${slug.join("/")}/` },
    openGraph: {
      title: page.frontmatter.title,
      description: page.frontmatter.description || undefined,
      type: "article",
    },
  };
}

export default async function DocsSlugPage({ params }: { readonly params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const page = loadDocPage(slug);
  if (!page) notFound();
  return <DocsArticle page={page} />;
}
