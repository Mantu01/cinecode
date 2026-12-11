import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type * as tsTypes from "typescript";

export interface AstModuleDependencies {
  readonly specifiers: readonly string[];
  readonly mediaRefs: readonly string[];
}

const MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|avif|gif|svg|mp4|mov|webm|mkv|avi|mp3|wav|ogg|aac|flac|m4a|ttf|otf|woff2?|glb|gltf|obj|vtt|srt|cube)$/i;
const FALLBACK_IMPORT_RE = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const FALLBACK_MODULE_PROP_RE = /\bmodule\s*:\s*['"]([^'"]+)['"]/g;
const FALLBACK_MEDIA_RE = /['"`]((?:media\/|\.\.?\/media\/)[^'"`\r\n]+?|(?:[^'"`\s()]+\.(?:png|jpe?g|webp|gif|svg|mp4|mov|webm|mp3|wav|ogg|flac|woff2?|ttf|otf|glb|gltf|obj)))['"`]/gi;

type TsModule = typeof tsTypes;
const tsCache = new Map<string, TsModule | null>();

/** Safely loads TypeScript compiler at runtime from projectRoot or package installation. */
export function tryLoadTypeScriptSync(rootDir?: string): TsModule | null {
  const key = rootDir ? resolve(rootDir) : "__default__";
  if (tsCache.has(key)) return tsCache.get(key) ?? null;

  const candidates = rootDir ? [join(rootDir, "package.json"), import.meta.url] : [import.meta.url];
  for (const anchor of candidates) {
    try {
      const req = createRequire(anchor);
      const mod = req("typescript") as TsModule;
      if (mod && typeof mod.createSourceFile === "function") {
        tsCache.set(key, mod);
        return mod;
      }
    } catch {
      // Note: handled: try next resolution anchor when typescript is absent in projectRoot
    }
  }
  tsCache.set(key, null);
  return null;
}

function unquoteStringNode(node: tsTypes.Node, ts: TsModule): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

function isMediaStringLiteral(value: string): boolean {
  if (!value || value.startsWith("http://") || value.startsWith("https://") || value.startsWith("data:")) return false;
  if (value.startsWith("media/") || value.startsWith("./media/") || value.startsWith("../media/")) return true;
  if (value.startsWith("./") || value.startsWith("../") || isAbsolute(value)) {
    return MEDIA_EXT_RE.test(value);
  }
  return !value.includes(" ") && MEDIA_EXT_RE.test(value);
}

/** Extracts static/dynamic ES imports, `canvasClip.module` entries, and media paths via TS AST. */
export function extractAstModuleDependencies(
  filePath: string,
  source: string,
  rootDir?: string,
): AstModuleDependencies {
  const specifiers = new Set<string>();
  const mediaRefs = new Set<string>();
  const ts = tryLoadTypeScriptSync(rootDir ?? dirname(filePath));

  if (!ts) {
    FALLBACK_IMPORT_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = FALLBACK_IMPORT_RE.exec(source)) !== null) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (spec) specifiers.add(spec);
    }
    FALLBACK_MODULE_PROP_RE.lastIndex = 0;
    while ((m = FALLBACK_MODULE_PROP_RE.exec(source)) !== null) {
      if (m[1]) specifiers.add(m[1]);
    }
    FALLBACK_MEDIA_RE.lastIndex = 0;
    while ((m = FALLBACK_MEDIA_RE.exec(source)) !== null) {
      if (m[1]) mediaRefs.add(m[1]);
    }
    return { specifiers: [...specifiers], mediaRefs: [...mediaRefs] };
  }

  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, false);
  const visit = (node: tsTypes.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      const text = unquoteStringNode(node.moduleSpecifier, ts);
      if (text) specifiers.add(text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const text = unquoteStringNode(node.moduleReference.expression, ts);
      if (text) specifiers.add(text);
    } else if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const arg0 = node.arguments[0]!;
      const exprText = ts.isIdentifier(node.expression) ? node.expression.text : "";
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword || exprText === "require") {
        const text = unquoteStringNode(arg0, ts);
        if (text) specifiers.add(text);
      } else if (exprText === "canvasClip" && ts.isObjectLiteralExpression(arg0)) {
        for (const prop of arg0.properties) {
          if (ts.isPropertyAssignment(prop)) {
            const name = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : "";
            if (name === "module") {
              const modPath = unquoteStringNode(prop.initializer, ts);
              if (modPath) specifiers.add(modPath);
            }
          }
        }
      }
    } else if (ts.isPropertyAssignment(node)) {
      const propName = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : "";
      if (propName === "module") {
        const modPath = unquoteStringNode(node.initializer, ts);
        if (modPath && (modPath.startsWith("./") || modPath.startsWith("../") || modPath.startsWith("cinecode:"))) {
          specifiers.add(modPath);
        }
      }
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (isMediaStringLiteral(node.text)) mediaRefs.add(node.text);
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return { specifiers: [...specifiers], mediaRefs: [...mediaRefs] };
}
