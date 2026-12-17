import Link from "next/link";
import { Badge } from "@cinecode/ui/components/badge";
import { buttonVariants } from "@cinecode/ui/components/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@cinecode/ui/components/card";
import { Separator } from "@cinecode/ui/components/separator";
import { cn } from "@cinecode/ui/lib/utils";
import { ArrowRight, ArrowUpRight, Boxes, Braces, Cpu, FileCode2, ShieldCheck, Terminal } from "lucide-react";
import { highlightCode } from "@/lib/markdown-html";
import { getFlatDocs } from "@/lib/docs-corpus";

const SAMPLE = `import { compose, solid, text, track } from "cinecode";

export default compose(
  { name: "hello", size: "1080p", fps: 30, duration: "4s" },
  [
    track("backdrop", [solid("#0f172a").for("4s")]),
    track("headline", [
      text("CINECODE", {
        fontSize: 88,
        color: "#f8fafc",
        keyframes: { opacity: [[0, 0], [0.6, 1, "easeOutCubic"]] },
      }).at("0.25s").for("3.75s"),
    ]),
  ],
);`;

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Deterministic by construction",
    description: "Every frame is a pure function of time and an explicit integer seed. Render order never changes pixels.",
  },
  {
    icon: Boxes,
    title: "Four isolated roots",
    description: "Source, media, output, and cache stay strictly separated. The pipeline reads and writes nowhere else.",
  },
  {
    icon: FileCode2,
    title: "Zero-build TypeScript",
    description: "Native type stripping on Node 22.18+. Erasable syntax only, no extra compiler in the loop.",
  },
  {
    icon: Terminal,
    title: "19 CLI verbs",
    description: "Validate, inspect, still, render, preview, compare, export, and diagnose from one canonical CLI.",
  },
  {
    icon: Cpu,
    title: "Offline and private",
    description: "No telemetry. Network access only happens on the two commands that explicitly ask for it.",
  },
  {
    icon: Braces,
    title: "107 coded errors",
    description: "Every failure carries a CCxxxx code, a reason, and an actionable fix hint that works offline.",
  },
];

const ROOTS = [
  { root: "src/", label: "Source", note: "Compositions and timelines" },
  { root: "media/", label: "Media", note: "Images, audio, video, fonts" },
  { root: "output/", label: "Output", note: "Videos, stills, documents" },
  { root: ".cinecode/cache/", label: "Cache", note: "Deterministic render cache" },
];

const DOC_LINKS = [
  { title: "Getting started", description: "Conceptual model, prerequisites, layout, and the verify loop.", href: "/docs/getting-started" },
  { title: "Guides", description: "Timelines, media, audio, and plugin authoring end to end.", href: "/docs/guides" },
  { title: "API reference", description: "Every export from the cinecode package, generated from contracts.", href: "/docs/reference/api" },
];

export default function HomePage() {
  const totalDocs = getFlatDocs().length;
  return (
    <>
      <main className="home" id="main">
        <section className="hero">
          <div className="hero-grid">
            <div className="hero-copy">
              <p className="eyebrow">
                <span className="eyebrow-dot" aria-hidden />
                Cinecode framework v1.0.0
              </p>
              <h1>
                Deterministic media, <em>written in TypeScript.</em>
              </h1>
              <p className="hero-lede">
                A code-first rendering framework for video, motion graphics, SVG, PDF, 3D, and audio. Declare the
                composition once. Render the same frames everywhere.
              </p>
              <div className="hero-actions">
                <Link prefetch={false} href="/docs" className={cn(buttonVariants({ size: "lg" }), "hero-primary")}>
                  Read the documentation
                  <ArrowRight aria-hidden />
                </Link>
                <Link prefetch={false} href="/docs/getting-started/verify-loop" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
                  See the verify loop
                </Link>
              </div>
              <dl className="hero-facts">
                <div>
                  <dt>Runtime</dt>
                  <dd>Node &gt;=22.18.0</dd>
                </div>
                <div>
                  <dt>Modules</dt>
                  <dd>Native ESM</dd>
                </div>
                <div>
                  <dt>License</dt>
                  <dd>MIT</dd>
                </div>
              </dl>
            </div>

            <div className="hero-panel">
              <div className="hero-panel-bar">
                <span>main.ts</span>
                <span>cinecode</span>
              </div>
              <pre>
                <code dangerouslySetInnerHTML={{ __html: highlightCode(SAMPLE, "ts") }} />
              </pre>
              <div className="hero-panel-run">
                <Terminal aria-hidden />
                <code>cinecode render</code>
                <span>output/videos/hello.mp4</span>
              </div>
            </div>
          </div>
        </section>

        <div className="home-ticker" aria-hidden>
          <span>Deterministic frames</span>
          <span>Four roots</span>
          <span>Offline first</span>
          <span>Machine mode</span>
          <span>Zero telemetry</span>
          <span>Typed contracts</span>
        </div>

        <section className="home-section" aria-labelledby="features-heading">
          <div className="section-heading">
            <p className="section-kicker">01 / Principles</p>
            <h2 id="features-heading">A rendering engine with no surprises</h2>
            <p>Strict isolation, pure evaluation, and contracts that fail loudly before a frame is wasted.</p>
          </div>
          <div className="feature-grid">
            {FEATURES.map((feature, index) => {
              const Icon = feature.icon;
              return (
                <Card key={feature.title} className="feature-card">
                  <CardHeader>
                    <span className="feature-index">{String(index + 1).padStart(2, "0")}</span>
                    <Icon aria-hidden className="feature-icon" />
                    <CardTitle>{feature.title}</CardTitle>
                    <CardDescription>{feature.description}</CardDescription>
                  </CardHeader>
                </Card>
              );
            })}
          </div>
        </section>

        <section className="home-section home-roots" aria-labelledby="roots-heading">
          <div className="roots-copy">
            <p className="section-kicker">02 / Isolation</p>
            <h2 id="roots-heading">Four roots. Nothing outside them.</h2>
            <p>
              Cinecode resolves every path against exactly four project roots. The render pipeline never reads outside
              source or media, and never writes outside output or cache. Preview stays read-only.
            </p>
            <Link prefetch={false} href="/docs/architecture/four-roots-and-isolation" className="text-link">
              Read the isolation contract
              <ArrowUpRight aria-hidden />
            </Link>
          </div>
          <div className="roots-grid">
            {ROOTS.map((root) => (
              <div key={root.root} className="root-cell">
                <code>{root.root}</code>
                <strong>{root.label}</strong>
                <span>{root.note}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="home-section" aria-labelledby="docs-heading">
          <div className="section-heading">
            <p className="section-kicker">03 / Documentation</p>
            <h2 id="docs-heading">Generated from the contracts themselves</h2>
            <p>{totalDocs} pages track the compiled exports, CLI specs, JSON schemas, and error catalog.</p>
          </div>
          <div className="docs-link-grid">
            {DOC_LINKS.map((doc) => (
              <Link prefetch={false} key={doc.href} href={doc.href} className="docs-link-card">
                <span className="docs-link-arrow">
                  <ArrowUpRight aria-hidden />
                </span>
                <h3>{doc.title}</h3>
                <p>{doc.description}</p>
                <span className="docs-link-more">Open section</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="home-cta">
          <div>
            <Badge variant="outline">Start in three commands</Badge>
            <h2>From empty directory to master render.</h2>
          </div>
          <div className="home-cta-actions">
            <Link prefetch={false} href="/docs/getting-started" className={cn(buttonVariants({ size: "lg" }), "hero-primary")}>
              Quickstart
              <ArrowRight aria-hidden />
            </Link>
            <Link prefetch={false} href="/docs/reference/cli/render" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "home-cta-secondary")}>
              cinecode render
            </Link>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <div className="site-footer-brand">
            <span className="brand-mark" aria-hidden>
              C
            </span>
            <div>
              <p>Cinecode</p>
              <span>Deterministic media rendering for Node.js.</span>
            </div>
          </div>
          <Separator className="site-footer-rule" />
          <div className="site-footer-links">
            <div>
              <p>Documentation</p>
              <Link prefetch={false} href="/docs/getting-started">Getting started</Link>
              <Link prefetch={false} href="/docs/reference/cli">CLI reference</Link>
              <Link prefetch={false} href="/docs/reference/api">API reference</Link>
              <Link prefetch={false} href="/docs/messages">Error codes</Link>
            </div>
            <div>
              <p>Machine access</p>
              <Link prefetch={false} href="/docs/llms.txt">llms.txt</Link>
              <Link prefetch={false} href="/docs/llms-full.txt">llms-full.txt</Link>
              <Link prefetch={false} href="/docs/reference/schemas">JSON schemas</Link>
            </div>
            <div>
              <p>Project</p>
              <a href="https://github.com/Mantu01/cinecode" target="_blank" rel="noreferrer">
                GitHub
              </a>
              <a href="https://www.npmjs.com/package/cinecode" target="_blank" rel="noreferrer">
                npm
              </a>
              <a href="https://github.com/Mantu01/cinecode/blob/main/LICENSE" target="_blank" rel="noreferrer">
                MIT license
              </a>
            </div>
          </div>
          <p className="site-footer-note">© {new Date().getFullYear()} Cinecode. Built with Next.js and shadcn/ui.</p>
        </div>
      </footer>
    </>
  );
}
