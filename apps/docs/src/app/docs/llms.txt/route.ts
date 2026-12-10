import { loadLlmsText } from "@/lib/docs-corpus";

export function GET() {
  const content = loadLlmsText("llms.txt");
  if (!content) {
    return new Response("llms.txt not found\n", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  return new Response(content, {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
