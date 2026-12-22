import { AUTHORING_CODES, type ValidationIssue, authoringIssue } from "./errors.js";

/** Strips comments and string literals while keeping exact line/column offsets and template expressions. */
export function normalizeSource(source: string): string {
  const out: string[] = [];
  const templateBraces: number[] = [];
  let mode: "code" | "line" | "block" | "single" | "double" | "template" = "code";
  const blank = (ch: string): string => (ch === "\n" || ch === "\r" ? ch : " ");

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]!;
    const next = source[i + 1] ?? "";
    if (mode === "line") {
      if (ch === "\n") mode = "code";
      out.push(blank(ch));
    } else if (mode === "block") {
      if (ch === "*" && next === "/") { out.push("  "); i += 1; mode = "code"; }
      else out.push(blank(ch));
    } else if (mode === "single" || mode === "double" || mode === "template") {
      if (ch === "\\" && next) { out.push("  "); i += 1; }
      else if (mode === "template" && ch === "$" && next === "{") { templateBraces.push(1); out.push("${"); i += 1; mode = "code"; }
      else if ((mode === "single" && ch === "'") || (mode === "double" && ch === '"') || (mode === "template" && ch === "`")) { out.push(" "); mode = "code"; }
      else out.push(blank(ch));
    } else if (ch === "/" && next === "/") { out.push("  "); i += 1; mode = "line"; }
    else if (ch === "/" && next === "*") { out.push("  "); i += 1; mode = "block"; }
    else if (ch === "'") { out.push(" "); mode = "single"; }
    else if (ch === '"') { out.push(" "); mode = "double"; }
    else if (ch === "`") { out.push(" "); mode = "template"; }
    else {
      if (templateBraces.length > 0) {
        const top = templateBraces.length - 1;
        if (ch === "{") templateBraces[top] = templateBraces[top]! + 1;
        else if (ch === "}" && (templateBraces[top] = templateBraces[top]! - 1) <= 0) {
          templateBraces.pop();
          mode = "template";
        }
      }
      out.push(ch);
    }
  }
  return out.join("");
}

const DETERMINISM_BLOCKLIST: readonly (readonly [api: string, pattern: RegExp, hint: string])[] = [
  ["Date.now", /\bDate\.now\s*\(/, "Pass time or frame explicitly instead of using Date.now()."],
  ["new Date", /\bnew\s+Date\s*\(\s*\)/, "Pass explicit timestamp or frame instead of new Date()."],
  ["Math.random", /\bMath\.random\s*\(/, "Use random(seed), noise1d(seed, t) or noise2d(seed, x, y) from cinecode instead of Math.random()."],
  ["performance.now", /\bperformance\.now\s*\(/, "Use frame numbers or composition duration instead of performance.now()."],
  ["crypto.randomUUID", /\bcrypto\.randomUUID\s*\(/, "Generate deterministic IDs or use seeded randomness instead of crypto.randomUUID()."],
  ["crypto.getRandomValues", /\bcrypto\.getRandomValues\s*\(/, "Use seeded PRNG instead of crypto.getRandomValues()."],
  ["toLocaleString", /\.toLocaleString\s*\(/, "Specify explicit locale and options or use deterministic formatting instead of toLocaleString()."],
  ["toLocaleDateString", /\.toLocaleDateString\s*\(/, "Specify explicit locale and options or use deterministic formatting instead of toLocaleDateString()."],
  ["toLocaleTimeString", /\.toLocaleTimeString\s*\(/, "Specify explicit locale and options or use deterministic formatting instead of toLocaleTimeString()."],
  ["Intl.DateTimeFormat", /\bIntl\.DateTimeFormat\b/, "Ensure explicit locale and timezone are specified for Intl.DateTimeFormat."],
  ["Intl.NumberFormat", /\bIntl\.NumberFormat\b/, "Ensure explicit locale is specified for Intl.NumberFormat."],
  ["readdirSync", /\b(?:fs\.)?readdirSync\s*\(/, "Filesystem readdirSync returns arbitrary order; sort entries explicitly or use media catalog."],
  ["readdir", /\b(?:fs\.)?readdir\s*\(/, "Filesystem readdir returns arbitrary order; sort entries explicitly or use media catalog."],
  ["readFileSync", /\b(?:fs\.)?readFileSync\s*\(/, "Use project media catalog instead of direct readFileSync."],
  ["readFile", /\b(?:fs\.)?readFile\s*\(/, "Use project media catalog instead of direct readFile."],
  ["openSync", /\b(?:fs\.)?openSync\s*\(/, "Use project media catalog instead of direct openSync."],
  ["render", /\brender\s*\(/, "Render must not be invoked inside composition source."],
  ["renderStill", /\brenderStill\s*\(/, "Render must not be invoked inside composition source."],
  ["renderVideo", /\brenderVideo\s*\(/, "Render must not be invoked inside composition source."],
];

export function scanDeterminism(source: string, file: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const lines = normalizeSource(source).split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const [api, pattern, hint] of DETERMINISM_BLOCKLIST) {
      const match = pattern.exec(line);
      if (match) {
        issues.push(
          authoringIssue(AUTHORING_CODES.nonDeterministicApi, `Non-deterministic API "${api}" used in ${file}`, {
            hint,
            position: { file, line: i + 1, column: match.index + 1 },
          }),
        );
      }
    }
  });
  return issues;
}
