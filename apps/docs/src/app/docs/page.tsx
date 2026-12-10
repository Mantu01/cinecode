import { notFound } from "next/navigation";
import { DocsArticle } from "@/components/DocsArticle";
import { loadDocPage } from "@/lib/docs-corpus";

export default function DocsRootPage() {
  const page = loadDocPage([]);
  if (!page) notFound();
  return <DocsArticle page={page} />;
}
