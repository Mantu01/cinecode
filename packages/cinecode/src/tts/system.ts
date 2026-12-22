import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { AudioBuffer } from "../audio/types.js";
import { decodeAudio } from "../audio/decode.js";
import { createError, ErrorCode } from "../errors/index.js";
import { recordDegradation } from "../errors/degradations.js";
import type { TtsEngine, TtsOptions, TtsVoice } from "./engine.js";

function run(command: string, args: readonly string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true });
    child.on("error", () => resolve(127));
    child.on("close", (code) => resolve(code ?? 1));
  });
}

interface SystemCommandSpec {
  readonly command: string;
  readonly buildArgs: (text: string, outputPath: string, options: TtsOptions) => string[];
}

export function probeLinuxTtsCommand(): "espeak" | "espeak-ng" {
  for (const candidate of ["espeak", "espeak-ng"] as const) {
    const res = spawnSync(candidate, ["--version"], { stdio: "ignore", windowsHide: true });
    if (!res.error || (res.error as { code?: string }).code !== "ENOENT") {
      return candidate;
    }
  }
  return "espeak";
}

export function resolveSystemTtsCommand(
  platform: NodeJS.Platform = process.platform,
  linuxCommand: "espeak" | "espeak-ng" = "espeak",
): SystemCommandSpec | null {
  if (platform === "darwin") {
    return {
      command: "say",
      buildArgs: (text, outputPath, options) => {
        const rate = Math.round((options.speed ?? 1) * 180);
        return [
          ...(options.voice ? ["-v", options.voice] : []),
          "-r",
          String(rate),
          "-o",
          outputPath,
          "--data-format=LEF32@22050",
          text,
        ];
      },
    };
  }
  if (platform === "win32") {
    return {
      command: "powershell",
      buildArgs: (text, outputPath, options) => {
        const rate = Math.max(-10, Math.min(10, Math.round(((options.speed ?? 1) - 1) * 5)));
        const textB64 = Buffer.from(text, "utf8").toString("base64");
        const pathB64 = Buffer.from(outputPath, "utf8").toString("base64");
        const voiceB64 = options.voice ? Buffer.from(options.voice, "utf8").toString("base64") : "";
        const voiceLine = voiceB64
          ? `$v = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${voiceB64}')); try { $s.SelectVoice($v) } catch { [Console]::Error.WriteLine("voice fallback: " + $_.Exception.Message) }`
          : "";
        const script = [
          "Add-Type -AssemblyName System.Speech",
          "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
          ...(voiceLine ? [voiceLine] : []),
          `$s.Rate = ${rate}`,
          `$out = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${pathB64}'))`,
          `$txt = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${textB64}'))`,
          "$s.SetOutputToWaveFile($out)",
          "$s.Speak($txt)",
          "$s.Dispose()",
        ].join("; ");
        const encoded = Buffer.from(script, "utf16le").toString("base64");
        return ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded];
      },
    };
  }
  if (platform === "linux") {
    return {
      command: linuxCommand,
      buildArgs: (text, outputPath, options) => {
        const speed = Math.max(80, Math.min(450, Math.round((options.speed ?? 1) * 160)));
        const voiceOrLang = options.voice ?? options.language;
        const pitch = options.pitch !== undefined ? Math.max(0, Math.min(99, Math.round(50 + options.pitch * 4))) : undefined;
        return [
          ...(voiceOrLang ? ["-v", voiceOrLang] : []),
          ...(pitch !== undefined ? ["-p", String(pitch)] : []),
          "-s",
          String(speed),
          "-w",
          outputPath,
          text,
        ];
      },
    };
  }
  return null;
}

export function systemTts(
  platform: NodeJS.Platform = process.platform,
  engineOptions: { readonly cacheDir?: string; readonly linuxCommand?: "espeak-ng" | "espeak" } = {},
): TtsEngine {
  const runtimeLinuxCommand =
    engineOptions.linuxCommand ?? (platform === "linux" ? probeLinuxTtsCommand() : undefined);
  const spec = resolveSystemTtsCommand(platform, runtimeLinuxCommand);
  return {
    name: "system",
    available: spec !== null,
    async synthesize(text: string, options: TtsOptions = {}): Promise<AudioBuffer> {
      if (!spec) {
        throw createError(
          ErrorCode.CC5401,
          { engine: "system", reason: `no system speech engine for platform "${platform}"` },
          { fixHint: "Install espeak-ng or espeak on Linux, use System.Speech on Windows, or use 'say' on macOS." },
        );
      }
      recordDegradation({
        code: ErrorCode.CC5401,
        what: "system TTS speech synthesis",
        reason: `OS-native synthesizer "${spec.command}" cadence and voice differ across platforms`,
        input: text.slice(0, 48),
        instead: "synthesizing speech via host system TTS",
      });
      const rootCache = options.cacheDir ?? engineOptions.cacheDir ?? join(process.cwd(), ".cinecode", "cache");
      const tmpBase = join(rootCache, "tmp");
      await mkdir(tmpBase, { recursive: true });
      const directory = await mkdtemp(join(tmpBase, "cinecode-tts-"));
      const outputPath = join(directory, "speech.wav");
      try {
        const code = await run(spec.command, spec.buildArgs(text, outputPath, options));
        if (code !== 0) {
          throw createError(
            ErrorCode.CC5401,
            { engine: "system", reason: `command "${spec.command}" exited with code ${code}` },
            { fixHint: `Ensure "${spec.command}" is installed (espeak-ng/espeak on Linux) and has an available voice.` },
          );
        }
        return decodeVoiceOutput(outputPath, options);
      } finally {
        await rm(directory, { recursive: true, force: true }).catch(() => undefined);
      }
    },
    async getVoices(): Promise<readonly TtsVoice[]> {
      return spec ? [{ name: "system", language: "en-US" }] : [];
    },
  };
}

export async function decodeVoiceOutput(path: string, options: TtsOptions): Promise<AudioBuffer> {
  const decoded = await decodeAudio(path, {
    targetSampleRate: 48000,
    targetChannels: 1,
  });
  const volume = Math.max(0, Math.min(2, options.volume ?? 1));
  if (volume === 1) return decoded.buffer;
  const data = new Float32Array(decoded.buffer.data.length);
  for (let i = 0; i < data.length; i += 1) data[i] = (decoded.buffer.data[i] ?? 0) * volume;
  return { ...decoded.buffer, data };
}
