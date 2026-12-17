import { buildLlmsFullText } from "@/lib/docs-corpus";

export const dynamic = "force-static";

export function GET() {
  return new Response(buildLlmsFullText(), {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
