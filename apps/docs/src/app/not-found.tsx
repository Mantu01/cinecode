import Link from "next/link";
import { buttonVariants } from "@cinecode/ui/components/button";
import { ArrowRight } from "lucide-react";

export default function NotFound() {
  return (
    <main className="not-found" id="main">
      <code>404 / Not found</code>
      <h1>This page is outside the four roots.</h1>
      <p>The documentation page you requested does not exist in the current corpus.</p>
      <Link prefetch={false} href="/docs" className={buttonVariants({ size: "lg" })}>
        Return to documentation
        <ArrowRight aria-hidden />
      </Link>
    </main>
  );
}
