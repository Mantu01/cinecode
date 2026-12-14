/** ANSI, colour-gating and clock primitives shared by CLI and dev terminal renderers. */

const CSI_LEAD = `[${String.fromCharCode(27, 155)}]`;
const ANSI_PATTERN = new RegExp(`${CSI_LEAD}\\\\[[0-9;?]*[ -/]*[@-~]`, "g");

export interface ColorGateOptions {
  readonly noColor?: boolean;
  readonly machine?: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly isTTY?: boolean;
}

/** Removes ANSI CSI escape sequences from terminal text. */
export function stripAnsiSequences(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

/** Detects whether the active terminal reliably supports Unicode box/spinner glyphs. */
export function supportsUnicode(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (env.TERM === "dumb") return false;
  if (platform === "win32") {
    return Boolean(
      env.WT_SESSION ||
        env.ConEmuANSI === "ON" ||
        env.TERM_PROGRAM === "vscode" ||
        env.TERM_PROGRAM === "WezTerm" ||
        env.TERM === "xterm-256color",
    );
  }
  const locale = (env.LC_ALL ?? env.LC_CTYPE ?? env.LANG ?? "").trim().toUpperCase();
  if (locale === "C" || locale === "POSIX") return false;
  return true;
}

/** Single colour decision: explicit flags first, then NO_COLOR, FORCE_COLOR, CI and TTY detection. */
export function shouldUseColor(options: ColorGateOptions = {}): boolean {
  if (options.noColor || options.machine) return false;
  const env = options.env ?? process.env;
  if (env.NO_COLOR || env.TERM === "dumb") return false;
  if (env.FORCE_COLOR && env.FORCE_COLOR !== "0") return true;
  if (env.CI && env.CI !== "false" && env.CI !== "0") return false;
  return options.isTTY === true;
}

/** Formats `HH:MM:SS` for terminal event prefixes. */
export function clockStamp(now: Date = new Date()): string {
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}
