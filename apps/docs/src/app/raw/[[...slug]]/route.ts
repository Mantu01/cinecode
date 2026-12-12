import type { NextRequest } from "next/server";
import { buildLlmsFullText, listDocRelPaths, loadDocPage, loadLlmsText } from "@/lib/docs-corpus";

export const dynamic = "force-static";

export function generateStaticParams() {
  return listDocRelPaths().map((rel) => ({ slug: rel.split("/") }));
}

export async function GET(_request: NextRequest, context: { readonly params: Promise<{ slug?: string[] }> }) {
  const { slug = [] } = await context.params;
  const joined = slug.join("/");

  if (joined === "llms-full.txt") {
    return new Response(buildLlmsFullText(), {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  if (slug.length === 1 && /^llms(-[a-z0-9-]+)?\.txt$/.test(slug[0]!)) {
    const txt = loadLlmsText(slug[0]!);
    if (!txt) {
      return new Response("Not found\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    return new Response(txt, {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const page = loadDocPage(slug);
  if (!page) {
    return new Response("Documentation page not found\n", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  return new Response(page.strippedMarkdown, {
    status: 200,
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "x-cinecode-doc": page.relPath,
    },
  });
}
