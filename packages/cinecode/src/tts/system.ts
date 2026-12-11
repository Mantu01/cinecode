import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AudioBuffer } from "../audio/types.js";
import { decodeAudioFile } from "../audio/decode.js";
import { createError, ErrorCode } from "../errors/index.js";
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

export function resolveSystemTtsCommand(platform: NodeJS.Platform = process.platform): SystemCommandSpec | null {
  if (platform === "darwin") {
    return {
      command: "say",
      buildArgs: (text, outputPath, options) => {
        const rate = Math.round((options.speed ?? 1) * 180);
        return ["-r", String(rate), "-o", outputPath, "--data-format=LEF32@22050", text];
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
        const script = [
          "Add-Type -AssemblyName System.Speech",
          "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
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
      command: "espeak",
      buildArgs: (text, outputPath, options) => {
        const speed = Math.max(80, Math.min(450, Math.round((options.speed ?? 1) * 160)));
        return ["-s", String(speed), "-w", outputPath, text];
      },
    };
  }
  return null;
}

export function createSystemTtsEngine(platform: NodeJS.Platform = process.platform): TtsEngine {
  const spec = resolveSystemTtsCommand(platform);
  return {
    name: "system",
    available: spec !== null,
    async synthesize(text: string, options: TtsOptions = {}): Promise<AudioBuffer> {
      if (!spec) {
        throw createError(
          ErrorCode.CC5401,
          { engine: "system", reason: `no system speech engine for platform "${platform}"` },
          { fixHint: "Install espeak on Linux, use System.Speech on Windows, or use 'say' on macOS." },
        );
      }
      const directory = await mkdtemp(join(tmpdir(), "cinecode-tts-"));
      const outputPath = join(directory, "speech.wav");
      try {
        const code = await run(spec.command, spec.buildArgs(text, outputPath, options));
        if (code !== 0) {
          throw createError(
            ErrorCode.CC5401,
            { engine: "system", reason: `command "${spec.command}" exited with code ${code}` },
            { fixHint: `Ensure "${spec.command}" is installed and has an available speech voice.` },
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
  const decoded = await decodeAudioFile(path, {
    targetSampleRate: 48000,
    targetChannels: 1,
  });
  const volume = Math.max(0, Math.min(2, options.volume ?? 1));
  if (volume === 1) return decoded.buffer;
  const data = new Float32Array(decoded.buffer.data.length);
  for (let i = 0; i < data.length; i += 1) data[i] = (decoded.buffer.data[i] ?? 0) * volume;
  return { ...decoded.buffer, data };
}
