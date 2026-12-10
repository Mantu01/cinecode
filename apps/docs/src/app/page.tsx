import Link from "next/link";
import { getNavSections } from "@/lib/docs-corpus";

export default function HomePage() {
  const sections = getNavSections();
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-16">
      <header className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-widest text-sky-600 dark:text-sky-400">
          Cinecode Framework v1
        </p>
        <h1 className="text-4xl font-bold tracking-tight">Evergreen Documentation Portal</h1>
        <p className="max-w-2xl text-base text-zinc-600 dark:text-zinc-400">
          Contract-driven documentation generated directly from compiled exports, CLI command specs, JSON schemas, and
          error catalogs. Every page is also available as raw stripped Markdown via <code>.md</code> URLs or{" "}
          <code>Accept: text/markdown</code>.
        </p>
      </header>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/docs"
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
        >
          Browse Docs
        </Link>
        <a
          href="/docs/llms.txt"
          className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
        >
          /docs/llms.txt
        </a>
        <a
          href="/docs/llms-full.txt"
          className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
        >
          /docs/llms-full.txt
        </a>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
        {sections.map((section) => (
          <Link
            key={section.href}
            href={section.href}
            className="rounded-xl border border-zinc-200 p-4 transition-colors hover:border-zinc-400 dark:border-zinc-800 dark:hover:border-zinc-600"
          >
            <h2 className="font-semibold">{section.title}</h2>
            <p className="mt-1 text-xs text-zinc-500">{section.href}</p>
          </Link>
        ))}
      </section>
    </main>
  );
}
