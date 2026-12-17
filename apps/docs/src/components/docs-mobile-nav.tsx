"use client";

import { useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@cinecode/ui/components/sheet";
import { DocsNav } from "@/components/docs-nav";
import { SidebarFooter } from "@/components/sidebar-footer";
import type { NavNode } from "@/lib/docs-corpus";
import { ListTree, X } from "lucide-react";

export function DocsMobileNav({ nodes }: { readonly nodes: readonly NavNode[] }) {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger className="docs-mobile-trigger">
        <ListTree aria-hidden />
        <span>Browse documentation</span>
      </SheetTrigger>
      <SheetContent side="left" className="docs-sheet" showCloseButton={false}>
        <SheetHeader className="docs-sheet-header">
          <div className="docs-sheet-head-row">
            <SheetTitle className="docs-sheet-title">Documentation</SheetTitle>
            <span className="sidebar-version">v1.0.0</span>
          </div>
          <SheetDescription className="docs-sheet-desc">Cinecode framework</SheetDescription>
          <button type="button" className="docs-sheet-close" onClick={() => setOpen(false)} aria-label="Close navigation">
            <X aria-hidden />
          </button>
        </SheetHeader>
        <div
          className="docs-sheet-scroll"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("a")) setOpen(false);
          }}
        >
          <DocsNav nodes={nodes} />
          <SidebarFooter />
        </div>
      </SheetContent>
    </Sheet>
  );
}
