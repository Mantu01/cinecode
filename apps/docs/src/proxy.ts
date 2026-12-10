import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith("/docs")) return NextResponse.next();

  const accept = request.headers.get("accept") ?? "";
  const wantsMarkdown = pathname.endsWith(".md") || accept.includes("text/markdown");
  const isLlmsTxt = /^\/docs\/llms(-[a-z0-9-]+)?\.txt$/.test(pathname);

  if (!wantsMarkdown && !isLlmsTxt) {
    return NextResponse.next();
  }

  const tail = pathname.slice("/docs".length);
  const rawPath = tail === "" || tail === "/" ? "/raw/index.md" : `/raw${tail}`;
  return NextResponse.rewrite(new URL(rawPath, request.url));
}

export const config = {
  matcher: ["/docs", "/docs/:path*"],
};
