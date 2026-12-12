"use client";

import { useEffect, useState } from "react";
import type { Heading } from "@/lib/docs-corpus";

export function Toc({ headings }: { readonly headings: readonly Heading[] }) {
  const [active, setActive] = useState(headings[0]?.id ?? "");

  useEffect(() => {
    const elements = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => element !== null);
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: "-88px 0px -68% 0px", threshold: [0, 1] },
    );

    for (const element of elements) observer.observe(element);
    return () => observer.disconnect();
  }, [headings]);

  if (headings.length === 0) return null;

  return (
    <nav className="toc" aria-label="On this page">
      <p className="toc-label">On this page</p>
      <ul className="toc-list">
        {headings.map((heading) => (
          <li key={heading.id} data-level={heading.level}>
            <a href={`#${heading.id}`} data-active={active === heading.id ? "true" : undefined} onClick={() => setActive(heading.id)}>
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
      <a className="toc-top" href="#top">
        Back to top
      </a>
    </nav>
  );
}
