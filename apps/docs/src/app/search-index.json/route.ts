import { getSearchIndex } from "@/lib/docs-corpus";

export const dynamic = "force-static";

export function GET() {
  return Response.json(getSearchIndex());
}
