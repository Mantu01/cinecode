import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@cinecode/ui/components/badge";
import { buttonVariants } from "@cinecode/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@cinecode/ui/components/card";
import { cn } from "@cinecode/ui/lib/utils";
import { ArrowRight, ArrowUpRight, Braces, FileCode2, ListTree, Terminal, TriangleAlert } from "lucide-react";
import { getFlatDocs, getHomeSections } from "@/lib/docs-corpus";
import { highlightCode } from "@/lib/markdown-html";

export const metadata: Metadata = {
  title: { absolute: "Documentation · Cinecode Docs" },
  description: "Cinecode framework v1 documentation: guides, API, CLI, config, schemas, and error codes.",
};

const QUICKSTART = ["npm create cinecode my-film", "cd my-film", "npm run dev"];

const LOOKUPS = [
  { title: "CLI reference", description: "19 canonical verbs, flags, and exit codes.", href: "/docs/reference/cli", icon: Terminal },
  { title: "Error codes", description: "107 CCxxxx diagnostics with fix hints.", href: "/docs/messages", icon: TriangleAlert },
  { title: "API reference", description: "Every package export and its contract.", href: "/docs/reference/api", icon: Braces },
  { title: "Schemas", description: "AIR v1, manifest, and config JSON schemas.", href: "/docs/reference/schemas", icon: ListTree },
];

export default function DocsHomePage() {
  const sections = getHomeSections();
  const total = getFlatDocs().length;

  return (
    <main className="docs-home" id="main">
      <header className="docs-home-header">
        <p className="doc-kicker">
          <span>Documentation</span>
          <span aria-hidden>/</span>
          <span>v1.0.0</span>
        </p>
        <h1>Cinecode documentation</h1>
        <p className="docs-home-lede">
          Deterministic, code-first media rendering for Node.js. Author timelines, audio, motion graphics, and 3D
          scenes in TypeScript, then render them from a single, reproducible contract.
        </p>
        <div className="docs-home-actions">
          <Link prefetch={false} href="/docs/getting-started" className={cn(buttonVariants({ size: "lg" }), "docs-home-cta")}>
            Start building
            <ArrowRight aria-hidden />
          </Link>
          <Link prefetch={false} href="/docs/reference/cli" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
            CLI reference
          </Link>
        </div>
        <div className="docs-home-stats">
          <span>
            <strong>{total}</strong> pages
          </span>
          <span>
            <strong>19</strong> CLI verbs
          </span>
          <span>
            <strong>107</strong> error codes
          </span>
          <span>
            Node <strong>&gt;=22.18.0</strong>
          </span>
        </div>
      </header>

      <section className="docs-home-sections" aria-labelledby="sections-heading">
        <div className="section-heading">
          <h2 id="sections-heading">Browse the manual</h2>
          <p>Five sections. Every page is generated from the compiled contracts.</p>
        </div>
        <div className="docs-home-grid">
          {sections.map((section) => (
            <Card key={section.href} className="docs-home-card">
              <CardHeader>
                <CardTitle>
                  <Link prefetch={false} href={section.href}>{section.title}</Link>
                </CardTitle>
                <CardDescription>{section.description || "Reference documentation."}</CardDescription>
              </CardHeader>
              <CardContent>
                <span className="docs-home-count">{section.count} pages</span>
                <Link prefetch={false} href={section.href} className="docs-home-card-link" aria-label={`Open ${section.title}`}>
                  <ArrowUpRight aria-hidden />
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="docs-home-quickstart" aria-labelledby="quickstart-heading">
        <div className="section-heading">
          <h2 id="quickstart-heading">Quickstart</h2>
          <p>Scaffold a project, start the dev server, and render a master file.</p>
        </div>
        <div className="docs-home-quickstart-grid">
          <div className="code-block">
            <div className="code-bar">
              <span>bash</span>
              <button type="button" data-copy-code>
                Copy
              </button>
            </div>
            <pre>
              <code dangerouslySetInnerHTML={{ __html: highlightCode(QUICKSTART.join("\n"), "bash") }} />
            </pre>
          </div>
          <ol className="docs-home-steps">
            <li>
              <span>01</span>
              <div>
                <strong>Scaffold</strong>
                <p>Interactive prompts or flags create a typed project with isolated roots.</p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>Author</strong>
                <p>Declare compositions, tracks, and keyframes in plain, erasable TypeScript.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>Render</strong>
                <p>Deterministic frames, audio mixdown, and verified containers out of the box.</p>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="docs-home-lookup" aria-labelledby="lookup-heading">
        <div className="section-heading">
          <h2 id="lookup-heading">Find the exact contract</h2>
          <p>Jump straight to the command, type, schema, or diagnostic you need.</p>
        </div>
        <div className="docs-home-lookup-grid">
          {LOOKUPS.map((item) => {
            const Icon = item.icon;
            return (
              <Link prefetch={false} key={item.href} href={item.href} className="docs-home-lookup-item">
                <Icon aria-hidden />
                <div>
                  <span>{item.title}</span>
                  <p>{item.description}</p>
                </div>
                <ArrowUpRight aria-hidden />
              </Link>
            );
          })}
        </div>
      </section>

      <section className="docs-home-agents" aria-labelledby="agents-heading">
        <div>
          <Badge variant="outline">Agent ready</Badge>
          <h2 id="agents-heading">Machine-readable documentation</h2>
          <p>
            Every page is available as raw Markdown. Index the full corpus through <code>llms.txt</code>, or stream the
            complete manual through a single file.
          </p>
        </div>
        <div className="docs-home-agent-links">
          <Link prefetch={false} href="/docs/llms.txt">
            <FileCode2 aria-hidden />
            <span>
              <code>/docs/llms.txt</code>
              <small>Index and routing</small>
            </span>
            <ArrowUpRight aria-hidden />
          </Link>
          <Link prefetch={false} href="/docs/llms-full.txt">
            <FileCode2 aria-hidden />
            <span>
              <code>/docs/llms-full.txt</code>
              <small>Complete corpus</small>
            </span>
            <ArrowUpRight aria-hidden />
          </Link>
        </div>
      </section>
    </main>
  );
}
