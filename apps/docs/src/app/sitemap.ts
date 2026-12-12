import type { MetadataRoute } from "next";
import { getFlatDocs } from "@/lib/docs-corpus";

export const dynamic = "force-static";

const BASE = "https://cinecode.dev";

function absolute(path: string): string {
  return `${BASE}${path.endsWith("/") ? path : `${path}/`}`;
}

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = getFlatDocs().map((doc) => ({
    url: absolute(doc.href),
    changeFrequency: "weekly" as const,
    priority: doc.href === "/docs" ? 0.9 : 0.7,
  }));
  return [
    { url: absolute("/"), changeFrequency: "weekly", priority: 1 },
    { url: absolute("/docs"), changeFrequency: "weekly", priority: 0.9 },
    ...pages,
  ];
}
