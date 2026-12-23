function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function skipNonCode(src: string, idx: number, end: number): number {
  const ch = src[idx];
  if (ch === "/" && src[idx + 1] === "/") {
    let i = idx + 2;
    while (i < end && src[i] !== "\n") i += 1;
    return i;
  }
  if (ch === "/" && src[idx + 1] === "*") {
    const close = src.indexOf("*/", idx + 2);
    return close === -1 || close >= end ? end : close + 2;
  }
  if (ch === '"' || ch === "'" || ch === "`") {
    let i = idx + 1;
    while (i < end && src[i] !== ch) {
      if (src[i] === "\\") i += 1;
      i += 1;
    }
    return Math.min(end, i + 1);
  }
  return idx;
}

const KEY_RE = /(?:"([^"]+)"|'([^']+)'|([A-Za-z_$][\w$-]*))\s*:/y;

function scanTopLevelKeys(src: string, open: number, close: number): Map<string, { open?: number; close?: number }> {
  const keys = new Map<string, { open?: number; close?: number }>();
  let depth = 0;
  let i = open + 1;
  while (i < close) {
    const nextIdx = skipNonCode(src, i, close);
    if (nextIdx !== i) {
      i = nextIdx;
      continue;
    }
    const ch = src[i]!;
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    else if (depth === 0) {
      KEY_RE.lastIndex = i;
      const km = KEY_RE.exec(src);
      if (km && km.index + km[0].length <= close) {
        const key = (km[1] ?? km[2] ?? km[3])!;
        let j = i + km[0].length;
        while (j < close && /\s/.test(src[j]!)) j += 1;
        if (src[j] === "{") {
          const objOpen = j;
          let d = 1;
          let k = objOpen + 1;
          while (k < close && d > 0) {
            const nk = skipNonCode(src, k, close);
            if (nk !== k) {
              k = nk;
              continue;
            }
            if (src[k] === "{") d += 1;
            else if (src[k] === "}") d -= 1;
            k += 1;
          }
          keys.set(key, { open: objOpen, close: k - 1 });
          i = k;
          continue;
        }
        keys.set(key, {});
        i = j;
        continue;
      }
    }
    i += 1;
  }
  return keys;
}

function insertMissingInBlock(source: string, open: number, close: number, additions: Readonly<Record<string, unknown>>, indent: string): string {
  let out = source;
  let end = close;
  for (const [k, v] of Object.entries(additions)) {
    const existing = scanTopLevelKeys(out, open, end).get(k);
    if (existing) {
      if (existing.open !== undefined && existing.close !== undefined && isPlainObject(v)) {
        const updated = insertMissingInBlock(out, existing.open, existing.close, v, `${indent}  `);
        end += updated.length - out.length;
        out = updated;
      }
      continue;
    }
    const codeEnd = lastCodeCharIndex(out, open, end);
    const tailChar = codeEnd >= 0 ? out[codeEnd] : "";
    const needsComma = tailChar !== "" && tailChar !== "{" && tailChar !== ",";
    const withComma = needsComma ? `${out.slice(0, codeEnd + 1)},${out.slice(codeEnd + 1, end)}` : out.slice(0, end);
    const before = withComma.trimEnd();
    const keyText = /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k);
    const insertion = `\n${indent}${keyText}: ${JSON.stringify(v)},`;
    const next = `${before}${insertion}\n${indent.slice(2)}${out.slice(end)}`;
    end = before.length + insertion.length + 1 + indent.slice(2).length;
    out = next;
  }
  return out;
}

function lastCodeCharIndex(src: string, open: number, close: number): number {
  let last = -1;
  let i = open + 1;
  while (i < close) {
    const nextIdx = skipNonCode(src, i, close);
    if (nextIdx !== i) {
      i = nextIdx;
      continue;
    }
    if (!/\s/.test(src[i]!)) last = i;
    i += 1;
  }
  return last;
}

/** Recursively appends missing keys inside `defineTheme({ base: { ... }, looks?: { ... } })` without altering existing keys or comments. */
export function mergeMissing(
  source: string,
  additions: Readonly<Record<string, unknown>>,
  section: "base" | `looks.${string}` = "base",
): string {
  const outer = source.indexOf("{");
  const close = source.lastIndexOf("}");
  if (outer === -1 || close <= outer) return source;
  const top = scanTopLevelKeys(source, outer, close);
  if (section === "base") {
    const base = top.get("base");
    if (!base || base.open === undefined || base.close === undefined) return source;
    return insertMissingInBlock(source, base.open, base.close, additions, "    ");
  }
  const lookName = section.slice("looks.".length);
  const looks = top.get("looks");
  if (!looks || looks.open === undefined || looks.close === undefined) {
    return insertMissingInBlock(source, outer, close, { looks: { [lookName]: additions } }, "  ");
  }
  const look = scanTopLevelKeys(source, looks.open, looks.close).get(lookName);
  if (!look || look.open === undefined || look.close === undefined) {
    return insertMissingInBlock(source, looks.open, looks.close, { [lookName]: additions }, "    ");
  }
  return insertMissingInBlock(source, look.open, look.close, additions, "      ");
}
