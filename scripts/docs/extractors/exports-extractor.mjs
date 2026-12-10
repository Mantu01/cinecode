import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(path.join(repoRoot, "package.json"));
const ts = require("typescript");

function walkDts(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkDts(full, out);
    else if (entry.isFile() && entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

function subpathSlug(subpath) {
  if (subpath === ".") return "root";
  return subpath.replace(/^\.\//, "").replace(/\.js$/, "").replace(/[^a-zA-Z0-9-]+/g, "-");
}

function classifySymbolKind(symbol) {
  const decl = symbol.valueDeclaration ?? symbol.declarations?.[0];
  if (!decl) return "type";
  if (ts.isFunctionDeclaration(decl) || ts.isMethodSignature(decl)) return "function";
  if (ts.isClassDeclaration(decl)) return "class";
  if (ts.isInterfaceDeclaration(decl)) return "interface";
  if (ts.isTypeAliasDeclaration(decl)) return "type";
  if (ts.isEnumDeclaration(decl)) return "enum";
  if (ts.isModuleDeclaration(decl)) return "namespace";
  if (ts.isVariableDeclaration(decl) || ts.isBindingElement(decl)) return "const";
  if (ts.isExportSpecifier(decl)) return "re-export";
  return "value";
}

function isTypeOnlyKind(kind) {
  return kind === "interface" || kind === "type";
}

function compactText(text, maxLen = 220) {
  const single = String(text ?? "").replace(/\s+/g, " ").trim();
  if (single.length <= maxLen) return single;
  return `${single.slice(0, maxLen - 3)}...`;
}

function extractJsDoc(symbol, checker) {
  const summary = compactText(ts.displayPartsToString(symbol.getDocumentationComment(checker)), 240);
  const tags = symbol.getJsDocTags(checker);
  let deprecated = null;
  const remarks = [];
  const examples = [];

  for (const tag of tags) {
    const body = ts.displayPartsToString(tag.text ?? []).trim();
    if (tag.name === "deprecated") {
      deprecated = body || "Deprecated";
    } else if (tag.name === "remarks" && body) {
      remarks.push(compactText(body, 200));
    } else if (tag.name === "example" && body) {
      examples.push(body);
    }
  }

  return { summary, deprecated, remarks, examples };
}

function extractSignature(symbol, checker, fallbackSourceFile) {
  const decl = symbol.valueDeclaration ?? symbol.declarations?.[0] ?? fallbackSourceFile;
  const kind = classifySymbolKind(symbol);
  const typeFlags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentModule;

  if (kind === "interface" || kind === "type") {
    const declaredType = checker.getDeclaredTypeOfSymbol(symbol);
    const rendered = checker.typeToString(declaredType, decl, typeFlags);
    return compactText(rendered, 140);
  }

  const type = checker.getTypeOfSymbolAtLocation(symbol, decl);
  const sigs = checker.getSignaturesOfType(type, ts.SignatureKind.Call);
  if (sigs.length > 0) {
    return compactText(checker.signatureToString(sigs[0], decl, typeFlags), 160);
  }
  return compactText(checker.typeToString(type, decl, typeFlags), 140);
}

/** Extracts all package.json exports and their .d.ts symbols using TypeScript Compiler API. */
export function extractPackageExports(rootDir = repoRoot) {
  const cinecodeDir = path.join(rootDir, "packages", "cinecode");
  const pkgPath = path.join(cinecodeDir, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const emitDir = path.join(cinecodeDir, "dist", "esm");
  const dtsFiles = walkDts(emitDir).sort();

  const program = ts.createProgram(dtsFiles, {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    skipLibCheck: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();

  const exportsList = [];
  for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
    if (subpath === "./package.json") continue;
    const importRel = typeof target === "string" ? target : target?.import;
    const typesRel = typeof target === "object" && target !== null ? target.types : undefined;
    const typesAbs = typesRel ? path.resolve(cinecodeDir, typesRel) : null;
    const sf = typesAbs ? program.getSourceFile(typesAbs) : undefined;
    const modSymbol = sf ? checker.getSymbolAtLocation(sf) : undefined;
    const exported = modSymbol ? checker.getExportsOfModule(modSymbol) : [];

    const symbols = exported
      .map((sym) => {
        const resolved = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
        const kind = classifySymbolKind(resolved);
        const directDoc = extractJsDoc(resolved, checker);
        const aliasDoc = directDoc.summary || directDoc.deprecated ? directDoc : extractJsDoc(sym, checker);
        const declFile = resolved.valueDeclaration?.getSourceFile()?.fileName ?? resolved.declarations?.[0]?.getSourceFile()?.fileName;
        return {
          name: sym.name,
          kind,
          typeOnly: isTypeOnlyKind(kind),
          signature: extractSignature(resolved, checker, sf),
          summary: aliasDoc.summary,
          deprecated: aliasDoc.deprecated,
          remarks: aliasDoc.remarks,
          examples: aliasDoc.examples,
          sourceDts: declFile ? path.relative(emitDir, declFile).replaceAll("\\", "/") : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    exportsList.push({
      subpath,
      slug: subpathSlug(subpath),
      importSpecifier: subpath === "." ? "cinecode" : `cinecode/${subpath.slice(2)}`,
      importPath: importRel ?? null,
      typesPath: typesRel ?? null,
      symbolCount: symbols.length,
      symbols,
    });
  }

  exportsList.sort((a, b) => a.subpath.localeCompare(b.subpath));
  return {
    packageName: pkg.name,
    version: pkg.version,
    exportCount: exportsList.length,
    totalSymbols: exportsList.reduce((acc, entry) => acc + entry.symbolCount, 0),
    exports: exportsList,
  };
}
