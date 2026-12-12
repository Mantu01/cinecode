import { loadLlmsText } from "@/lib/docs-corpus";

export function llmsResponse(name: string): Response {
  const content = loadLlmsText(name);
  if (!content) {
    return new Response(`${name} not found\n`, {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(content, {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
