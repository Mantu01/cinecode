import pc from "picocolors";
import { CINECODE_VERSION } from "../version.js";
import type { ErrorOverlayPayload } from "./hmr/overlay.js";

export type TerminalEventKind = "hmr" | "type" | "render" | "error" | "fixed" | "export" | "recycle" | "watch";

export interface TerminalUiOptions {
  readonly mode: "dev" | "preview";
  readonly readOnly: boolean;
  readonly quiet?: boolean;
  readonly json?: boolean;
  readonly events?: boolean;
  readonly noColor?: boolean;
  readonly writeLine?: (line: string) => void;
}

export interface StartupBannerInfo {
  readonly url: string;
  readonly host: string;
  readonly port: number;
  readonly allowNetwork: boolean;
  readonly targetSummary: string;
  readonly readyMs: number;
  readonly memoryBudgetMb: number;
  readonly writeToken?: string;
}

export interface TerminalUiController {
  printBanner(info: StartupBannerInfo): void;
  printShortcutHelp(): void;
  log(kind: TerminalEventKind, message: string, data?: Record<string, unknown>): void;
  logOverlay(overlay: ErrorOverlayPayload): void;
  attachStdinShortcuts(handlers: {
    readonly onReload: () => void;
    readonly onOpen: () => void;
    readonly onQuit: () => void;
  }): () => void;
}

function clockStamp(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function shouldUseColor(opts: TerminalUiOptions): boolean {
  if (opts.noColor || opts.json) return false;
  if (process.env.NO_COLOR && !process.env.FORCE_COLOR) return false;
  return Boolean(process.stderr.isTTY || process.env.FORCE_COLOR);
}

/** Creates a Vite/Next-grade stderr control-plane terminal reporter for dev/preview. */
export function createTerminalUi(options: TerminalUiOptions): TerminalUiController {
  const color = shouldUseColor(options);
  const paint = color ? pc : {
    cyan: (s: string) => s,
    green: (s: string) => s,
    yellow: (s: string) => s,
    red: (s: string) => s,
    magenta: (s: string) => s,
    blue: (s: string) => s,
    gray: (s: string) => s,
    dim: (s: string) => s,
    bold: (s: string) => s,
  };
  const emit = options.writeLine ?? ((line: string) => {
    process.stderr.write(`${line}\n`);
  });

  const emitNdjson = (kind: string, message: string, data?: Record<string, unknown>): void => {
    emit(JSON.stringify({ ts: new Date().toISOString(), kind, message, ...(data ?? {}) }));
  };

  const tagStyle = (kind: TerminalEventKind): string => {
    const label = `[${kind}]`;
    switch (kind) {
      case "hmr":
      case "fixed": return paint.green(label);
      case "error": return paint.red(label);
      case "type":
      case "watch": return paint.yellow(label);
      case "export":
      case "render": return paint.cyan(label);
      case "recycle": return paint.magenta(label);
    }
  };

  return {
    printBanner(info) {
      if (options.quiet) return;
      if (options.events && !options.json) {
        emitNdjson("ready", `Cinecode ${options.mode} ready at ${info.url}`, { ...info, readOnly: options.readOnly });
      }
      if (options.json) return;

      const badge = options.readOnly
        ? `${options.mode}-hmr (read-only)`
        : `${options.mode}-hmr`;
      const storage = options.readOnly
        ? `RAM-only (${info.memoryBudgetMb} MiB LRU, 0 bytes written to project tree)`
        : "Workspace cache enabled";
      const networkLine = info.allowNetwork
        ? `${info.url}`
        : paint.dim("use --allow-network to expose");

      const lines = [
        "",
        `  ${paint.bold(paint.cyan(`CINECODE v${CINECODE_VERSION}`))}  ${paint.green(badge)}  ${paint.dim(`ready in ${Math.max(1, Math.round(info.readyMs))} ms`)}`,
        "",
        `  ${paint.green("➜")}  ${paint.bold("Local:")}     ${paint.cyan(info.url)}`,
        `  ${paint.green("➜")}  ${paint.bold("Network:")}   ${networkLine}`,
        `  ${paint.green("➜")}  ${paint.bold("Target:")}    ${info.targetSummary}`,
        `  ${paint.green("➜")}  ${paint.bold("Storage:")}   ${storage}`,
      ];
      if (!options.readOnly && info.writeToken) {
        lines.push(`  ${paint.green("➜")}  ${paint.bold("Token:")}     ${info.writeToken}`);
      }
      if (process.stdin.isTTY) {
        lines.push(`  ${paint.green("➜")}  ${paint.bold("Shortcuts:")} press ${paint.bold("h")} + enter to show help`);
      }
      lines.push("");
      emit(lines.join("\n"));
    },

    printShortcutHelp() {
      if (options.quiet || options.json) return;
      emit([
        "",
        `  ${paint.bold("Shortcuts:")}`,
        `  ${paint.bold("r + enter")}  reload composition graph`,
        `  ${paint.bold("o + enter")}  open Studio preview in browser`,
        `  ${paint.bold("c + enter")}  clear terminal`,
        `  ${paint.bold("q + enter")}  stop server cleanly (exit 0)`,
        `  ${paint.bold("h + enter")}  show shortcuts`,
        "",
      ].join("\n"));
    },

    log(kind, message, data) {
      if (options.quiet && kind !== "error") return;
      if (options.events) {
        emitNdjson(kind, message, data);
        if (options.json) return;
      }
      if (options.json) return;
      emit(`${paint.dim(clockStamp())} ${tagStyle(kind)} ${message}`);
    },

    logOverlay(overlay) {
      if (options.events) emitNdjson("error", overlay.message, { code: overlay.code, file: overlay.file, line: overlay.line, fixHint: overlay.fixHint });
      if (options.json) return;
      const loc = overlay.file ? `${overlay.file}${overlay.line !== undefined ? `:${overlay.line}` : ""}` : "";
      emit(`${paint.dim(clockStamp())} ${paint.red("[error]")} ${paint.bold(overlay.code)} ${overlay.message}${loc ? ` (${loc})` : ""}`);
      if (overlay.codeFrame) {
        for (const frameLine of overlay.codeFrame.split(/\r?\n/)) {
          emit(`  ${frameLine}`);
        }
      }
      if (overlay.fixHint) {
        emit(`  ${paint.yellow("hint:")} ${overlay.fixHint}`);
      }
    },

    attachStdinShortcuts(handlers) {
      if (!process.stdin.isTTY || options.json || options.quiet) {
        return () => {};
      }
      let buffer = "";
      const onData = (chunk: Buffer | string): void => {
        const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        buffer += text;
        let idx: number;
        while ((idx = buffer.search(/[\r\n]/)) !== -1) {
          const cmd = buffer.slice(0, idx).trim().toLowerCase();
          buffer = buffer.slice(idx + 1).replace(/^\n/, "");
          if (cmd === "h") {
            this.printShortcutHelp();
          } else if (cmd === "r") {
            handlers.onReload();
          } else if (cmd === "o") {
            handlers.onOpen();
          } else if (cmd === "c") {
            if (color) process.stderr.write("\x1Bc");
          } else if (cmd === "q") {
            handlers.onQuit();
          }
        }
      };
      process.stdin.on("data", onData);
      process.stdin.resume();
      return () => {
        process.stdin.off("data", onData);
        process.stdin.pause();
      };
    },
  };
}
