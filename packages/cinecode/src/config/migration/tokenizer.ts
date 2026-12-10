import { createError, ErrorCode } from "../../errors/index.js";

export interface Token {
  type:
    | "braceOpen"
    | "braceClose"
    | "bracketOpen"
    | "bracketClose"
    | "colon"
    | "comma"
    | "parenOpen"
    | "parenClose"
    | "semicolon"
    | "dot"
    | "assign"
    | "string"
    | "number"
    | "boolean"
    | "null"
    | "identifier"
    | "comment";
  value: unknown; // Note: arbitrary JSON AST node value
  raw: string;
  line: number;
  col: number;
}

export function tokenize(source: string, absPath: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  let line = 1;
  let col = 1;

  function advance(count = 1): void {
    for (let i = 0; i < count; i++) {
      if (source[index + i] === "\n") {
        line++;
        col = 1;
      } else {
        col++;
      }
    }
    index += count;
  }

  while (index < source.length) {
    const ch = source[index]!;

    if (/\s/.test(ch)) {
      advance(1);
      continue;
    }

    if (ch === "/" && source[index + 1] === "/") {
      const startLine = line;
      const startCol = col;
      let raw = "";
      while (index < source.length && source[index] !== "\n") {
        raw += source[index];
        advance(1);
      }
      tokens.push({ type: "comment", value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    if (ch === "/" && source[index + 1] === "*") {
      const startLine = line;
      const startCol = col;
      let raw = "/*";
      advance(2);
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        raw += source[index];
        advance(1);
      }
      if (index < source.length) {
        raw += "*/";
        advance(2);
      }
      tokens.push({ type: "comment", value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    if (ch === "{") { tokens.push({ type: "braceOpen", value: "{", raw: "{", line, col }); advance(1); continue; }
    if (ch === "}") { tokens.push({ type: "braceClose", value: "}", raw: "}", line, col }); advance(1); continue; }
    if (ch === "[") { tokens.push({ type: "bracketOpen", value: "[", raw: "[", line, col }); advance(1); continue; }
    if (ch === "]") { tokens.push({ type: "bracketClose", value: "]", raw: "]", line, col }); advance(1); continue; }
    if (ch === ":") { tokens.push({ type: "colon", value: ":", raw: ":", line, col }); advance(1); continue; }
    if (ch === ",") { tokens.push({ type: "comma", value: ",", raw: ",", line, col }); advance(1); continue; }
    if (ch === "(") { tokens.push({ type: "parenOpen", value: "(", raw: "(", line, col }); advance(1); continue; }
    if (ch === ")") { tokens.push({ type: "parenClose", value: ")", raw: ")", line, col }); advance(1); continue; }
    if (ch === ";") { tokens.push({ type: "semicolon", value: ";", raw: ";", line, col }); advance(1); continue; }
    if (ch === ".") { tokens.push({ type: "dot", value: ".", raw: ".", line, col }); advance(1); continue; }
    if (ch === "=") { tokens.push({ type: "assign", value: "=", raw: "=", line, col }); advance(1); continue; }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      advance(1);
      let value = "";
      let raw = quote;
      while (index < source.length && source[index] !== quote) {
        if (source[index] === "\\") {
          raw += source[index];
          advance(1);
          if (index < source.length) {
            raw += source[index];
            const esc = source[index]!;
            if (esc === "n") value += "\n";
            else if (esc === "t") value += "\t";
            else if (esc === "r") value += "\r";
            else value += esc;
            advance(1);
          }
        } else {
          raw += source[index];
          value += source[index];
          advance(1);
        }
      }
      if (index >= source.length) {
        throw createError(
          ErrorCode.CC1006,
          { path: absPath, reason: "Unterminated string literal" },
          { location: { file: absPath, line: startLine, column: startCol } },
        );
      }
      raw += quote;
      advance(1);
      tokens.push({ type: "string", value, raw, line: startLine, col: startCol });
      continue;
    }

    if (/[0-9-]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let raw = "";
      if (ch === "-") {
        raw += "-";
        advance(1);
      }
      while (index < source.length && /[0-9.]/.test(source[index]!)) {
        raw += source[index];
        advance(1);
      }
      const num = Number(raw);
      if (Number.isNaN(num)) {
        throw createError(
          ErrorCode.CC1006,
          { path: absPath, reason: `Invalid number literal: ${raw}` },
          { location: { file: absPath, line: startLine, column: startCol } },
        );
      }
      tokens.push({ type: "number", value: num, raw, line: startLine, col: startCol });
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let raw = "";
      while (index < source.length && /[a-zA-Z0-9_$]/.test(source[index]!)) {
        raw += source[index];
        advance(1);
      }
      if (raw === "true") tokens.push({ type: "boolean", value: true, raw, line: startLine, col: startCol });
      else if (raw === "false") tokens.push({ type: "boolean", value: false, raw, line: startLine, col: startCol });
      else if (raw === "null") tokens.push({ type: "null", value: null, raw, line: startLine, col: startCol });
      else tokens.push({ type: "identifier", value: raw, raw, line: startLine, col: startCol });
      continue;
    }

    throw createError(
      ErrorCode.CC1006,
      { path: absPath, reason: `Unexpected character '${ch}'` },
      { location: { file: absPath, line, column: col } },
    );
  }

  return tokens;
}

export { parseCodeConfigSafe } from "./code-parser.js";
