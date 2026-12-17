import Link from "next/link";
import { GitBranch } from "lucide-react";
import { getFeaturedDocs } from "@/lib/docs-corpus";
import { SearchDialog } from "@/components/search-dialog";

const NAV = [
  { label: "Docs", href: "/docs" },
  { label: "Start", href: "/docs/getting-started" },
  { label: "API", href: "/docs/reference/api" },
  { label: "CLI", href: "/docs/reference/cli" },
  { label: "Errors", href: "/docs/messages" },
] as const;

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link prefetch={false} href="/" className="brand" aria-label="Cinecode home">
          <span className="brand-mark" aria-hidden>
            C
          </span>
          <span className="brand-name">Cinecode</span>
          <span className="brand-version">v1.0.0</span>
        </Link>
        <nav className="site-nav" aria-label="Primary">
          {NAV.map((item) => (
            <Link prefetch={false} key={item.href} href={item.href}>
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="site-actions">
          <SearchDialog featured={getFeaturedDocs()} />
          <a
            className="site-icon-link"
            href="https://github.com/Mantu01/cinecode"
            target="_blank"
            rel="noreferrer"
            aria-label="Cinecode on GitHub"
          >
            <GitBranch aria-hidden />
          </a>
        </div>
      </div>
    </header>
  );
}
