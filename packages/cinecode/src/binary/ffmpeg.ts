import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { resolveBinary } from "./resolver.js";
import { recordProcessSpawn } from "../media/cache-helpers.js";

export type ManagedBinaryName = "ffmpeg" | "ffprobe";

export interface BinarySpawnOptions {
  readonly cwd?: string;
  readonly binaryPath?: string;
}

export interface BinaryExecResult {
  readonly code: number | null;
  readonly stderr: string;
  readonly stdout: Buffer;
  readonly error?: Error;
}

export function spawnManagedBinary(
  name: ManagedBinaryName,
  args: readonly string[],
  options: BinarySpawnOptions = {},
): ChildProcessWithoutNullStreams {
  const binPath = options.binaryPath ?? resolveBinary(name).path;
  recordProcessSpawn();
  return spawn(binPath, [...args], {
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    cwd: options.cwd,
  });
}

export function spawnFfmpegProcess(
  args: readonly string[],
  options: BinarySpawnOptions = {},
): ChildProcessWithoutNullStreams {
  return spawnManagedBinary("ffmpeg", args, options);
}

export function execManagedBinary(
  name: ManagedBinaryName,
  args: readonly string[],
  options: BinarySpawnOptions & { readonly stdin?: Buffer; readonly collectStdout?: boolean; readonly signal?: AbortSignal } = {},
): Promise<BinaryExecResult> {
  return new Promise((resolve) => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawnManagedBinary(name, args, options);
    } catch (err) {
      resolve({
        code: null,
        stderr: err instanceof Error ? err.message : String(err),
        stdout: Buffer.alloc(0),
        error: err instanceof Error ? err : new Error(String(err)),
      });
      return;
    }

    let settled = false;
    let stderr = "";
    const stdoutChunks: Buffer[] = [];
    const finish = (res: BinaryExecResult): void => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener("abort", onAbort);
      resolve(res);
    };
    const onAbort = (): void => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Note: handled: process may have exited
      }
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    if (options.collectStdout) {
      child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    } else {
      child.stdout.resume();
    }
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.stdin.on("error", (err) => {
      if (!stderr) stderr = err.message;
    });
    if (options.stdin) {
      child.stdin.end(options.stdin);
    } else {
      child.stdin.end();
    }
    child.on("error", (err) => {
      finish({ code: null, stderr: err.message, stdout: Buffer.alloc(0), error: err });
    });
    child.on("close", (code) => {
      finish({
        code,
        stderr,
        stdout: stdoutChunks.length > 0 ? Buffer.concat(stdoutChunks) : Buffer.alloc(0),
      });
    });
  });
}

export function execFfmpeg(
  args: readonly string[],
  options: BinarySpawnOptions & { readonly stdin?: Buffer; readonly collectStdout?: boolean; readonly signal?: AbortSignal } = {},
): Promise<BinaryExecResult> {
  return execManagedBinary("ffmpeg", args, options);
}

export async function killChildGracefully(proc: ChildProcessWithoutNullStreams | null): Promise<void> {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  try {
    proc.kill(process.platform === "win32" ? "SIGTERM" : "SIGINT");
  } catch {
    // Note: handled: process may have exited concurrently
  }
  const exited = await new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    proc.once("close", () => done(true));
    const timer = setTimeout(() => done(false), 350);
  });
  if (!exited && proc.exitCode === null) {
    try {
      proc.kill("SIGKILL");
    } catch {
      // Note: handled: process may already be terminated
    }
    await new Promise<void>((resolve) => {
      proc.once("close", () => resolve());
      setTimeout(resolve, 500);
    });
  }
}

export async function pipeFramesToFfmpeg(options: {
  readonly args: readonly string[];
  readonly frames: AsyncIterable<Buffer>;
  readonly maxFrames?: number;
  readonly spawnOptions?: BinarySpawnOptions;
}): Promise<{ readonly code: number | null; readonly stderr: string; readonly count: number; readonly error?: Error }> {
  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawnFfmpegProcess(options.args, options.spawnOptions);
  } catch (err) {
    return {
      code: null,
      stderr: "",
      count: 0,
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }
  let stderr = "";
  let spawnErr: Error | undefined;
  let closed = false;
  let wakeDrain: (() => void) | null = null;
  const notifyClosed = (): void => {
    closed = true;
    wakeDrain?.();
    wakeDrain = null;
  };
  const exitPromise = new Promise<number | null>((resolve) => {
    child.on("error", (err) => {
      spawnErr = err;
      notifyClosed();
      resolve(null);
    });
    child.on("close", (code) => {
      notifyClosed();
      resolve(code);
    });
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  child.stdin.on("error", () => {
    notifyClosed();
  });

  let count = 0;
  for await (const frame of options.frames) {
    if (options.maxFrames !== undefined && count >= options.maxFrames) break;
    if (spawnErr || closed) break;
    if (!child.stdin.write(frame)) {
      await new Promise<void>((resolve) => {
        if (closed || spawnErr) return resolve();
        const onDrain = (): void => {
          child.stdin.off("drain", onDrain);
          wakeDrain = null;
          resolve();
        };
        wakeDrain = onDrain;
        child.stdin.once("drain", onDrain);
      });
    }
    count += 1;
  }
  child.stdin.end();
  const code = await exitPromise;
  return { code, stderr, count, error: spawnErr };
}
