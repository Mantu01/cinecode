import Link from "next/link";
import { ArrowUpRight, FileCode2, FileText, GitBranch } from "lucide-react";

const LINKS = [
  { label: "llms.txt", href: "/docs/llms.txt", icon: FileCode2 },
  { label: "llms-full.txt", href: "/docs/llms-full.txt", icon: FileText },
  { label: "GitHub", href: "https://github.com/Mantu01/cinecode", icon: GitBranch },
] as const;

export function SidebarFooter() {
  return (
    <div className="sidebar-footer">
      <p className="sidebar-footer-label">Resources</p>
      <ul>
        {LINKS.map((link) => {
          const Icon = link.icon;
          const external = link.href.startsWith("http");
          return (
            <li key={link.href}>
              <Link
                prefetch={false}
                href={link.href}
                target={external ? "_blank" : undefined}
                rel={external ? "noreferrer" : undefined}
              >
                <Icon aria-hidden />
                <span>{link.label}</span>
                <ArrowUpRight aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
