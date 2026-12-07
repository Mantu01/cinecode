import { parse } from "svg-parser";
import { DEFAULT_MEDIA_LIMITS } from "../config/defaults.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { SvgElement } from "./types.js";
import { buildElement, findRootSvg, type ParsedNode } from "./tree.js";
import { extractDefs } from "./defs.js";

export interface SvgParseOptions {
  readonly maxSvgBytes?: number;
  readonly maxSvgNodes?: number;
}

const EXTERNAL_REF_RE = /^(https?:|ftp:|file:|\/\/)/i;
const STYLE_URL_RE = /url\(\s*['"]?\s*([^'")\s]+)\s*['"]?\s*\)/gi;

function validateSvgAstSafety(
  node: ParsedNode,
  sourcePath: string,
  maxNodes: number,
  state: { count: number },
): void {
  state.count += 1;
  if (state.count > maxNodes) {
    throw createError(
      ErrorCode.CC2003,
      { path: sourcePath, reason: `SVG exceeds maximum node count (${maxNodes})` },
      { fixHint: "Simplify the SVG or raise mediaLimits.maxSvgNodes in cinecode.config.ts." },
    );
  }
  const props = node.properties ?? {};
  for (const attr of ["href", "xlink:href", "src"]) {
    const val = props[attr];
    if (typeof val === "string" && EXTERNAL_REF_RE.test(val.trim())) {
      throw createError(
        ErrorCode.CC2003,
        { path: sourcePath, reason: `SVG external resource reference blocked in ${attr}: ${val}` },
        { fixHint: "Embed assets inline or remove external URLs from the SVG." },
      );
    }
  }
  if (typeof props.style === "string") {
    STYLE_URL_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = STYLE_URL_RE.exec(props.style)) !== null) {
      const target = match[1]?.trim() ?? "";
      if (EXTERNAL_REF_RE.test(target)) {
        throw createError(
          ErrorCode.CC2003,
          { path: sourcePath, reason: `SVG external resource reference blocked in style: ${target}` },
          { fixHint: "Remove external url(...) references from SVG styles." },
        );
      }
    }
  }
  for (const child of node.children ?? []) {
    validateSvgAstSafety(child, sourcePath, maxNodes, state);
  }
}

export function parseSvgSource(svgString: string, sourcePath = "SVG source", options: SvgParseOptions = {}): SvgElement {
  const maxBytes = options.maxSvgBytes ?? DEFAULT_MEDIA_LIMITS.maxSvgBytes;
  const maxNodes = options.maxSvgNodes ?? DEFAULT_MEDIA_LIMITS.maxSvgNodes;
  const byteLength = Buffer.byteLength(svgString, "utf8");
  if (byteLength === 0) {
    throw createError(ErrorCode.CC2003, { path: sourcePath, reason: "SVG source is empty (0 bytes)" });
  }
  if (byteLength > maxBytes) {
    throw createError(
      ErrorCode.CC2003,
      { path: sourcePath, reason: `SVG byte size (${byteLength}) exceeds maxSvgBytes (${maxBytes})` },
      { fixHint: "Optimize the SVG or raise mediaLimits.maxSvgBytes in cinecode.config.ts." },
    );
  }
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(svgString)) {
    throw createError(
      ErrorCode.CC2003,
      { path: sourcePath, reason: "SVG DOCTYPE and ENTITY declarations are blocked" },
      { fixHint: "Remove <!DOCTYPE> and <!ENTITY> declarations from the SVG." },
    );
  }

  let tree: ReturnType<typeof parse>;
  try {
    tree = parse(svgString);
  } catch (err) {
    throw createError(
      ErrorCode.CC2003,
      { path: sourcePath, reason: err instanceof Error ? err.message : "invalid SVG XML" },
      { cause: err, fixHint: "Check the SVG is well-formed XML with a single <svg> root." },
    );
  }
  if (!tree || typeof tree !== "object") {
    throw createError(ErrorCode.CC2003, { path: sourcePath, reason: "invalid SVG AST" }, {
      fixHint: "Check the SVG is well-formed XML with a single <svg> root.",
    });
  }
  const root = findRootSvg(tree);
  if (root === undefined) {
    throw createError(ErrorCode.CC2003, { path: sourcePath, reason: "no root <svg> element found" }, {
      fixHint: "Wrap the SVG content in a single <svg> root element.",
    });
  }
  validateSvgAstSafety(root, sourcePath, maxNodes, { count: 0 });
  const element = buildElement(root, {});
  return { ...element, defs: extractDefs(root) };
}
