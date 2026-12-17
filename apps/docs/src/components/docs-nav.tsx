"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavNode } from "@/lib/docs-corpus";
import { ChevronDown } from "lucide-react";

function isBranch(pathname: string, href: string): boolean {
  if (!href) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ node, pathname }: { readonly node: NavNode; readonly pathname: string }) {
  const active = pathname === node.href;
  return (
    <Link
      prefetch={false}
      href={node.href}
      className="nav-link"
      data-active={active ? "true" : undefined}
      aria-current={active ? "page" : undefined}
    >
      <span>{node.title}</span>
    </Link>
  );
}

function IndexLink({ node, pathname }: { readonly node: NavNode; readonly pathname: string }) {
  const active = pathname === node.href;
  return (
    <Link
      prefetch={false}
      href={node.href}
      className="nav-link nav-link-index"
      data-active={active ? "true" : undefined}
      aria-current={active ? "page" : undefined}
    >
      <span>Overview</span>
    </Link>
  );
}

function NavGroup({ node, pathname }: { readonly node: NavNode; readonly pathname: string }) {
  const branch = isBranch(pathname, node.href);
  return (
    <details className="nav-group" open={branch} data-branch={branch ? "true" : undefined}>
      <summary className="nav-group-title">
        <span>{node.title}</span>
        <ChevronDown aria-hidden className="nav-chevron" />
      </summary>
      <ul className="nav-group-list">
        {node.kind !== "group" && (
          <li>
            <IndexLink node={node} pathname={pathname} />
          </li>
        )}
        {node.children.map((child) =>
          child.children.length > 0 ? (
            <li key={child.relPath}>
              <NavGroup node={child} pathname={pathname} />
            </li>
          ) : (
            <li key={child.relPath}>
              <NavLink node={child} pathname={pathname} />
            </li>
          ),
        )}
      </ul>
    </details>
  );
}

function NavSection({
  node,
  pathname,
  defaultOpen,
}: {
  readonly node: NavNode;
  readonly pathname: string;
  readonly defaultOpen: boolean;
}) {
  const branch = isBranch(pathname, node.href);
  const compact = node.relPath === "messages/index.md";
  return (
    <details
      className="nav-section"
      open={branch || defaultOpen}
      data-branch={branch ? "true" : undefined}
    >
      <summary className="nav-section-trigger">
        <span>{node.title}</span>
        <ChevronDown aria-hidden className="nav-chevron" />
      </summary>
      <ul className="nav-section-list" data-compact={compact ? "true" : undefined}>
        <li>
          <IndexLink node={node} pathname={pathname} />
        </li>
        {node.children.map((child) =>
          child.children.length > 0 ? (
            <li key={child.relPath}>
              <NavGroup node={child} pathname={pathname} />
            </li>
          ) : (
            <li key={child.relPath}>
              <NavLink node={child} pathname={pathname} />
            </li>
          ),
        )}
      </ul>
    </details>
  );
}

export function DocsNav({ nodes }: { readonly nodes: readonly NavNode[] }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const path = pathname.replace(/\/+$/, "") || "/";

  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[data-active="true"]');
    const scroller = nav?.closest<HTMLElement>(".docs-sidebar-scroll, .docs-sheet-scroll");
    if (!active || !scroller) return;
    const link = active.getBoundingClientRect();
    const pane = scroller.getBoundingClientRect();
    const margin = 24;
    if (link.top >= pane.top + margin && link.bottom <= pane.bottom - margin) return;
    const target = link.top - pane.top + scroller.scrollTop - (pane.height - link.height) / 2;
    scroller.scrollTop = Math.max(0, target);
  }, [path]);

  return (
    <nav ref={navRef} className="docs-nav" aria-label="Documentation">
      <Link
        prefetch={false}
        href="/docs"
        className="nav-link nav-link-index"
        data-active={path === "/docs" ? "true" : undefined}
        aria-current={path === "/docs" ? "page" : undefined}
      >
        <span>Overview</span>
      </Link>
      {nodes.map((node, index) => (
        <NavSection
          key={node.relPath}
          node={node}
          pathname={path}
          defaultOpen={path === "/docs" && index === 0}
        />
      ))}
    </nav>
  );
}
