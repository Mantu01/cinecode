"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogTitle } from "@cinecode/ui/components/dialog";
import { Input } from "@cinecode/ui/components/input";
import { Kbd } from "@cinecode/ui/components/kbd";
import type { DocMeta, SearchEntry } from "@/lib/docs-corpus";
import { ArrowUpRight, CornerDownLeft, FileText, Search } from "lucide-react";

interface SearchDialogProps {
  readonly featured: readonly DocMeta[];
}

function score(entry: SearchEntry, query: string): number {
  const title = entry.title.toLowerCase();
  if (title === query) return 100;
  if (title.startsWith(query)) return 80;
  if (title.includes(query)) return 60;
  if (entry.description.toLowerCase().includes(query)) return 40;
  if (entry.section.toLowerCase().includes(query)) return 20;
  return 0;
}

export function SearchDialog({ featured }: SearchDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [entries, setEntries] = useState<SearchEntry[]>([]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    let subscribed = true;
    fetch("/search-index.json")
      .then((response) => (response.ok ? response.json() : []))
      .then((data: unknown) => {
        if (subscribed) setEntries(Array.isArray(data) ? (data as SearchEntry[]) : []);
      })
      .catch(() => {
        if (subscribed) setEntries([]);
      });
    return () => {
      subscribed = false;
    };
  }, [open]);

  const results = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];
    return entries
      .map((entry) => ({ entry, value: score(entry, trimmed) }))
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value || a.entry.title.length - b.entry.title.length)
      .slice(0, 40)
      .map((item) => item.entry);
  }, [entries, query]);

  useEffect(() => {
    document.getElementById(`search-result-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const navigate = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href === "/" || href.endsWith("/") ? href : `${href}/`);
  };

  const fallbackItems = useMemo<SearchEntry[]>(
    () => featured.map((entry) => ({ ...entry, section: "Featured" })),
    [featured],
  );
  const items: SearchEntry[] = query.trim() ? results : fallbackItems;
  const activeIndex = items.length === 0 ? 0 : Math.min(active, items.length - 1);
  const listId = "docs-search-results";

  return (
    <>
      <button type="button" className="search-trigger" onClick={() => setOpen(true)} aria-label="Search documentation">
        <Search aria-hidden className="search-trigger-icon" />
        <span className="search-trigger-label">Search documentation</span>
        <span className="search-trigger-keys" aria-hidden>
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="search-panel translate-y-0" showCloseButton={false}>
          <DialogTitle className="sr-only">Search documentation</DialogTitle>
          <div className="search-input-row">
            <Search aria-hidden className="search-input-icon" />
            <Input
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((current) => (items.length ? (current + 1) % items.length : 0));
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((current) => (items.length ? (current - 1 + items.length) % items.length : 0));
                }
                if (event.key === "Enter" && items[activeIndex]) {
                  event.preventDefault();
                  navigate(items[activeIndex]!.href);
                }
              }}
              placeholder="Search pages, commands, error codes"
              aria-label="Search documentation"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={items[activeIndex] ? `search-result-${activeIndex}` : undefined}
              className="search-input"
            />
            <Kbd className="search-esc">Esc</Kbd>
          </div>
          <div className="search-list" id={listId} role="listbox" aria-label="Search results">
            {!query.trim() && <p className="search-list-label">Jump to</p>}
            {query.trim() && results.length === 0 && <p className="search-empty">No pages match “{query.trim()}”.</p>}
            {items.map((entry, index) => (
              <button
                key={`${entry.href}-${entry.title}`}
                id={`search-result-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                data-active={index === activeIndex ? "true" : undefined}
                className="search-result"
                onMouseEnter={() => setActive(index)}
                onClick={() => navigate(entry.href)}
              >
                <FileText aria-hidden className="search-result-icon" />
                <span className="search-result-body">
                  <span className="search-result-title">{entry.title}</span>
                  <span className="search-result-meta">{entry.section}</span>
                </span>
                {index === activeIndex ? (
                  <CornerDownLeft aria-hidden className="search-result-enter" />
                ) : (
                  <ArrowUpRight aria-hidden className="search-result-open" />
                )}
              </button>
            ))}
          </div>
          <div className="search-foot">
            <span>
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> to navigate
            </span>
            <span>
              <Kbd>Enter</Kbd> to open
            </span>
            <span className="search-foot-brand">Cinecode Docs</span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
