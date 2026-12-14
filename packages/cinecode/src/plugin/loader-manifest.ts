import { existsSync, readFileSync } from "node:fs";
import { createError, ErrorCode } from "../errors/codes.js";
import type { CinecodePlugin, PluginKind } from "./types.js";

export interface PackagePluginInfo {
  readonly name: string;
  readonly version: string;
  readonly kind: PluginKind;
  readonly source: string;
  readonly main?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
}

function parseManifest(raw: unknown, source: string): PackagePluginInfo {
  const pkg = (raw ?? {}) as Record<string, unknown>;
  const cinecode = (pkg.cinecode ?? {}) as Record<string, unknown>;
  const name = typeof pkg.name === "string" ? pkg.name : typeof cinecode.name === "string" ? cinecode.name : source;
  const version = typeof pkg.version === "string" ? pkg.version : "0.0.0";
  const kind = (typeof cinecode.kind === "string" ? cinecode.kind : "effect") as PluginKind;
  const main = typeof pkg.main === "string" ? pkg.main : typeof cinecode.main === "string" ? cinecode.main : undefined;
  const dependencies = (pkg.dependencies ?? undefined) as Readonly<Record<string, string>> | undefined;
  return { name, version, kind, source, main, dependencies };
}

export function discoverPluginFromPackageJson(packageJsonPath: string): PackagePluginInfo | null {
  if (!existsSync(packageJsonPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
    const pkg = (raw ?? {}) as Record<string, unknown>;
    const cinecode = (pkg.cinecode ?? undefined) as Record<string, unknown> | undefined;
    if (!cinecode && typeof pkg.name !== "string") return null;
    if (!cinecode && !(pkg as Record<string, unknown>).main) return null;
    if (!cinecode && typeof pkg.name === "string" && !pkg.name.includes("cinecode")) return null;
    return parseManifest(raw, packageJsonPath);
  // Note: handled: optional value absent; caller handles the fallback
  } catch {
    return null;
  }
}

function semverParts(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/, "").split("-")[0]!.split(".");
  const major = Number.parseInt(cleaned[0] ?? "0", 10) || 0;
  const minor = Number.parseInt(cleaned[1] ?? "0", 10) || 0;
  const patch = Number.parseInt(cleaned[2] ?? "0", 10) || 0;
  return [major, minor, patch];
}

export function isCompatibleVersion(required: string, actual: string): boolean {
  const req = required.trim();
  if (req === "*" || req === "") return true;
  const [aMaj, aMin, aPat] = semverParts(actual);
  const operators: readonly ((">" | "<" | ">=" | "<=" | "^" | "~" | "=") | undefined)[] = [">=", "<=", ">", "<", "^", "~", "="];
  let op: string | undefined;
  let rest = req;
  for (const candidate of operators) {
    if (candidate && rest.startsWith(candidate)) {
      op = candidate;
      rest = rest.slice(candidate.length).trim();
      break;
    }
  }
  const [rMaj, rMin, rPat] = semverParts(rest || "0.0.0");
  const cmp = (x: readonly [number, number, number], y: readonly [number, number, number]): number =>
    x[0] !== y[0] ? x[0] - y[0] : x[1] !== y[1] ? x[1] - y[1] : x[2] - y[2];
  const actual3: [number, number, number] = [aMaj, aMin, aPat];
  const req3: [number, number, number] = [rMaj, rMin, rPat];
  const diff = cmp(actual3, req3);
  switch (op) {
    case undefined:
    case "=":
      return diff === 0;
    case ">":
      return diff > 0;
    case "<":
      return diff < 0;
    case ">=":
      return diff >= 0;
    case "<=":
      return diff <= 0;
    case "^":
      if (rMaj > 0) return aMaj === rMaj && diff >= 0;
      if (rMin > 0) return aMaj === 0 && aMin === rMin && diff >= 0;
      return aMaj === 0 && aMin === 0 && aPat === rPat;
    case "~":
      return aMaj === rMaj && aMin === rMin && diff >= 0;
    default:
      return diff === 0;
  }
}

export interface PluginDependencyIssue {
  readonly plugin: string;
  readonly dependency: string;
  readonly requirement: string;
  readonly found: string | null;
}

export function checkDependencies(plugins: readonly CinecodePlugin[]): readonly PluginDependencyIssue[] {
  const byName = new Map<string, CinecodePlugin>();
  for (const plugin of plugins) byName.set(plugin.manifest.name, plugin);
  const issues: PluginDependencyIssue[] = [];
  for (const plugin of plugins) {
    const deps = plugin.manifest.dependencies;
    if (!deps) continue;
    for (const [depName, requirement] of Object.entries(deps)) {
      const found = byName.get(depName);
      if (!found) {
        issues.push({ plugin: plugin.manifest.name, dependency: depName, requirement, found: null });
      } else if (!isCompatibleVersion(requirement, found.manifest.version)) {
        issues.push({ plugin: plugin.manifest.name, dependency: depName, requirement, found: found.manifest.version });
      }
    }
  }
  return issues;
}

export function assertDependencies(plugins: readonly CinecodePlugin[]): void {
  const issues = checkDependencies(plugins);
  const first = issues[0];
  if (!first) return;
  throw createError(
    ErrorCode.CC8004,
    { plugin: first.plugin, dependency: first.dependency, requirement: first.requirement, found: first.found ?? "not registered" },
    { fixHint: issues.length > 1 ? `and ${issues.length - 1} more dependency issue(s)` : "Register the required plugin version before this one." },
  );
}
