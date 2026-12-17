import type { Metadata } from "next";
import { DocsMobileNav } from "@/components/docs-mobile-nav";
import { DocsNav } from "@/components/docs-nav";
import { SidebarFooter } from "@/components/sidebar-footer";
import { getNavTree } from "@/lib/docs-corpus";

export const metadata: Metadata = {
  title: {
    default: "Documentation",
    template: "%s · Cinecode Docs",
  },
};

export default function DocsLayout({ children }: LayoutProps<"/docs">) {
  const nav = getNavTree();
  return (
    <div className="docs-shell">
      <aside className="docs-sidebar">
        <div className="docs-sidebar-inner">
          <div className="docs-sidebar-head">
            <div className="sidebar-head-row">
              <p className="sidebar-title">Documentation</p>
              <span className="sidebar-version">v1.0.0</span>
            </div>
            <p className="sidebar-eyebrow">Cinecode framework</p>
          </div>
          <div className="docs-sidebar-scroll">
            <DocsNav nodes={nav} />
          </div>
          <SidebarFooter />
        </div>
      </aside>
      <div className="docs-content" id="main">
        <div className="docs-mobile-controls">
          <DocsMobileNav nodes={nav} />
        </div>
        {children}
      </div>
    </div>
  );
}
