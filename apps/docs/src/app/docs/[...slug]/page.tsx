import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DocsArticle } from "@/components/DocsArticle";
import { listStaticDocSlugs, loadDocPage } from "@/lib/docs-corpus";

export function generateStaticParams() {
  return listStaticDocSlugs().map((slug) => ({ slug }));
}

async function DocsContent({ params }: { readonly params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const page = loadDocPage(slug);
  if (!page) notFound();
  return <DocsArticle page={page} />;
}

export default function DocsSlugPage({ params }: { readonly params: Promise<{ slug: string[] }> }) {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-zinc-500">Loading documentation...</div>}>
      <DocsContent params={params} />
    </Suspense>
  );
}
