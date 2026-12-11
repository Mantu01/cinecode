import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { isMainThread, parentPort } from "node:worker_threads";
import type * as tsTypes from "typescript";
import { extractCodeFrame } from "../../errors/code-frame.js";
import { tryLoadTypeScriptSync } from "../ast-deps.js";

export interface TypecheckDiagnosticItem {
  readonly code: "CC1006" | "CC1010";
  readonly tsCode: number;
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly file: string;
  readonly line?: number;
  readonly column?: number;
  readonly codeFrame?: string;
  readonly fixHint: string;
}

export interface TypecheckWorkerRequest {
  readonly id: number;
  readonly kind: "init" | "check" | "dispose";
  readonly rootDir?: string;
  readonly files?: readonly string[];
  readonly virtualMediaDts?: string;
}

export interface TypecheckWorkerResponse {
  readonly id: number;
  readonly ok: boolean;
  readonly available: boolean;
  readonly diagnostics: readonly TypecheckDiagnosticItem[];
}

const VIRTUAL_MEDIA_DTS_PATH = "__virtual__/cinecode-media.d.ts";

class InMemoryTsChecker {
  private readonly rootDir: string;
  private readonly ts: typeof tsTypes | null;
  private service: tsTypes.LanguageService | null = null;
  private readonly versions = new Map<string, number>();
  private readonly rootFiles = new Set<string>();
  private virtualMediaDts = "";
  private virtualDtsPath = "";

  constructor(rootDir: string, virtualMediaDts = "") {
    this.rootDir = resolve(rootDir);
    this.ts = tryLoadTypeScriptSync(this.rootDir);
    this.virtualMediaDts = virtualMediaDts;
    this.virtualDtsPath = resolve(this.rootDir, VIRTUAL_MEDIA_DTS_PATH);
    if (this.ts) this.initService();
  }

  get isAvailable(): boolean {
    return this.ts !== null && this.service !== null;
  }

  private initService(): void {
    const ts = this.ts;
    if (!ts) return;

    let options: tsTypes.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      allowImportingTsExtensions: true,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
    };

    const configPath = ts.findConfigFile(this.rootDir, ts.sys.fileExists, "tsconfig.json");
    if (configPath) {
      const readRes = ts.readConfigFile(configPath, ts.sys.readFile);
      if (!readRes.error && readRes.config) {
        const parsed = ts.parseJsonConfigFileContent(readRes.config, ts.sys, dirname(configPath));
        options = { ...parsed.options, noEmit: true, skipLibCheck: true };
        for (const f of parsed.fileNames) this.rootFiles.add(resolve(f));
      }
    }

    const getRootFiles = (): string[] => [...this.rootFiles];
    const getVersion = (fileName: string): string => String(this.versions.get(resolve(fileName)) ?? 0);
    const getSnapshot = (fileName: string): tsTypes.IScriptSnapshot | undefined => {
      const abs = resolve(fileName);
      if (abs === this.virtualDtsPath) {
        return this.virtualMediaDts ? ts.ScriptSnapshot.fromString(this.virtualMediaDts) : undefined;
      }
      try {
        if (!existsSync(abs)) return undefined;
        return ts.ScriptSnapshot.fromString(readFileSync(abs, "utf8"));
      } catch {
        return undefined;
      }
    };
    const host: tsTypes.LanguageServiceHost = {
      getCompilationSettings: () => options,
      getScriptFileNames: () => {
        const list = getRootFiles();
        if (this.virtualMediaDts && !list.includes(this.virtualDtsPath)) {
          list.push(this.virtualDtsPath);
        }
        return list;
      },
      getScriptVersion: getVersion,
      getScriptSnapshot: getSnapshot,
      getCurrentDirectory: () => this.rootDir,
      getDefaultLibFileName: (opts) => ts.getDefaultLibFilePath(opts),
      fileExists: (p) => resolve(p) === this.virtualDtsPath ? Boolean(this.virtualMediaDts) : ts.sys.fileExists(p),
      readFile: (p) => resolve(p) === this.virtualDtsPath ? this.virtualMediaDts : ts.sys.readFile(p),
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
      resolveModuleNameLiterals: (moduleLiterals, containingFile, _redirected, opts) => {
        return moduleLiterals.map((lit) => {
          if (lit.text === "cinecode:media" && this.virtualMediaDts) {
            return {
              resolvedModule: {
                resolvedFileName: this.virtualDtsPath,
                extension: ts.Extension.Dts,
                isExternalLibraryImport: false,
              },
            };
          }
          return ts.resolveModuleName(lit.text, containingFile, opts, host);
        });
      },
    };

    this.service = ts.createLanguageService(host, ts.createDocumentRegistry());
  }

  check(files: readonly string[], virtualMediaDts?: string): readonly TypecheckDiagnosticItem[] {
    if (!this.ts || !this.service) return [];
    if (virtualMediaDts !== undefined && virtualMediaDts !== this.virtualMediaDts) {
      this.virtualMediaDts = virtualMediaDts;
      this.versions.set(this.virtualDtsPath, (this.versions.get(this.virtualDtsPath) ?? 0) + 1);
    }

    const targets: string[] = [];
    for (const file of files) {
      const abs = resolve(file);
      if (!/\.(?:ts|tsx|mts|cts)$/i.test(abs)) continue;
      if (!existsSync(abs)) continue;
      this.rootFiles.add(abs);
      this.versions.set(abs, (this.versions.get(abs) ?? 0) + 1);
      targets.push(abs);
    }

    const out: TypecheckDiagnosticItem[] = [];
    for (const target of targets) {
      const syntactic = this.service.getSyntacticDiagnostics(target);
      const semantic = this.service.getSemanticDiagnostics(target);
      for (const diag of [...syntactic, ...semantic]) {
        const msg = this.ts.flattenDiagnosticMessageText(diag.messageText, "\n");
        let line: number | undefined;
        let column: number | undefined;
        if (diag.file && typeof diag.start === "number") {
          const lc = diag.file.getLineAndCharacterOfPosition(diag.start);
          line = lc.line + 1;
          column = lc.character + 1;
        }
        const filePath = diag.file?.fileName ?? target;
        const codeFrame = line !== undefined
          ? extractCodeFrame(filePath, line, column, { contextLines: 4, color: false })
          : undefined;
        out.push({
          code: diag.category === this.ts.DiagnosticCategory.Error && (syntactic as readonly tsTypes.Diagnostic[]).includes(diag) ? "CC1006" : "CC1010",
          tsCode: diag.code,
          severity: diag.category === this.ts.DiagnosticCategory.Error ? "error" : "warning",
          message: `TS${diag.code}: ${msg}`,
          file: filePath,
          line,
          column,
          codeFrame,
          fixHint: `Fix TypeScript diagnostic TS${diag.code} in ${join(filePath)}`,
        });
      }
    }
    return out;
  }

  dispose(): void {
    this.service?.dispose();
    this.service = null;
    this.versions.clear();
    this.rootFiles.clear();
  }
}

export function createInMemoryTsChecker(rootDir: string, virtualMediaDts = ""): {
  isAvailable: boolean;
  check: (files: readonly string[], virtualMediaDts?: string) => readonly TypecheckDiagnosticItem[];
  dispose: () => void;
} {
  const instance = new InMemoryTsChecker(rootDir, virtualMediaDts);
  return {
    get isAvailable() { return instance.isAvailable; },
    check: (files, dts) => instance.check(files, dts),
    dispose: () => instance.dispose(),
  };
}

if (!isMainThread && parentPort) {
  let checker: InMemoryTsChecker | null = null;
  parentPort.on("message", (msg: TypecheckWorkerRequest) => {
    try {
      if (msg.kind === "init") {
        checker?.dispose();
        checker = msg.rootDir ? new InMemoryTsChecker(msg.rootDir, msg.virtualMediaDts ?? "") : null;
        parentPort!.postMessage({
          id: msg.id,
          ok: true,
          available: checker?.isAvailable ?? false,
          diagnostics: [],
        } satisfies TypecheckWorkerResponse);
      } else if (msg.kind === "check") {
        const diagnostics = checker ? checker.check(msg.files ?? [], msg.virtualMediaDts) : [];
        parentPort!.postMessage({
          id: msg.id,
          ok: diagnostics.every((d) => d.severity !== "error"),
          available: checker?.isAvailable ?? false,
          diagnostics,
        } satisfies TypecheckWorkerResponse);
      } else if (msg.kind === "dispose") {
        checker?.dispose();
        checker = null;
        parentPort!.postMessage({ id: msg.id, ok: true, available: false, diagnostics: [] } satisfies TypecheckWorkerResponse);
      }
    } catch {
      parentPort!.postMessage({ id: msg.id, ok: true, available: false, diagnostics: [] } satisfies TypecheckWorkerResponse);
    }
  });
}
