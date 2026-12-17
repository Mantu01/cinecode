import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { createError, ErrorCode } from "../errors/codes.js";
import type { VideoEncoder, EncoderResult } from "../formats/index.js";
import type { FrameSink } from "./sinks.js";
import type { ProgressReporter } from "./progress.js";
import { FrameSpool } from "./frame-spool.js";

export async function executeTwoPassEncoding(params: {
  readonly twoPass: boolean;
  readonly passLogFile?: string;
  readonly cacheDir: string;
  readonly planExtension?: string;
  readonly tempVideoPath: string;
  readonly outputPath: string;
  readonly createVideoSink: (targetPath: string, pass?: 1 | 2, passLogFile?: string) => Promise<VideoEncoder>;
  readonly runFrameProducer: (sink: FrameSink, isPass2?: boolean) => Promise<EncoderResult>;
  readonly reporter: ProgressReporter;
  readonly memoryBudgetMb?: number;
}): Promise<{ videoEncoder: VideoEncoder; videoResult: EncoderResult }> {
  const {
    twoPass,
    passLogFile,
    cacheDir,
    planExtension,
    tempVideoPath,
    outputPath,
    createVideoSink,
    runFrameProducer,
    reporter,
    memoryBudgetMb,
  } = params;

  let videoEncoder: VideoEncoder;
  let videoResult: EncoderResult;

  await mkdir(dirname(tempVideoPath), { recursive: true });
  await mkdir(dirname(outputPath), { recursive: true });

  if (twoPass && passLogFile) {
    const spoolMemCap = memoryBudgetMb !== undefined && memoryBudgetMb > 0
      ? Math.min(32 * 1024 * 1024, Math.floor(memoryBudgetMb * 1024 * 1024 * 0.25))
      : 32 * 1024 * 1024;
    const spool = new FrameSpool(cacheDir, spoolMemCap);
    const analysisPath = join(cacheDir, `two-pass-analysis-${randomUUID().slice(0, 8)}${planExtension || ".mp4"}`);
    const pass1Encoder = await createVideoSink(analysisPath, 1, passLogFile);
    const teeSink: FrameSink = {
      async addFrame(buffer: Buffer): Promise<void> {
        await spool.append(buffer);
        await pass1Encoder.addFrame(buffer);
      },
      finish: () => pass1Encoder.finish(),
      cancel: () => pass1Encoder.cancel(),
    };
    try {
      const pass1Result = await runFrameProducer(teeSink);
      await rm(analysisPath, { force: true });
      if (!pass1Result.success) {
        throw pass1Result.errorObject ?? createError(ErrorCode.CC4002, { details: pass1Result.error ?? "Two-pass analysis failed" });
      }
      reporter.setStage("encoding");
      let pass2Encoder: VideoEncoder | null = null;
      try {
        pass2Encoder = await createVideoSink(tempVideoPath, 2, passLogFile);
        videoEncoder = pass2Encoder;
        for await (const frameBuffer of spool) {
          await videoEncoder.addFrame(frameBuffer);
        }
        videoResult = await videoEncoder.finish();
        pass2Encoder = null;
      } catch (err) {
        await pass2Encoder?.cancel().catch(() => undefined);
        throw err;
      }
      await Promise.all([
        rm(`${passLogFile}-0.log`, { force: true }),
        rm(`${passLogFile}-0.log.mbtree`, { force: true }),
      ]).catch(() => undefined);
      if (!videoResult.success) {
        throw videoResult.errorObject ?? createError(ErrorCode.CC4002, { details: videoResult.error ?? "Two-pass encoding failed" }, { location: { file: outputPath } });
      }
    } finally {
      await rm(analysisPath, { force: true }).catch(() => undefined);
      await spool.dispose();
    }
  } else {
    videoEncoder = await createVideoSink(tempVideoPath);
    videoResult = await runFrameProducer(videoEncoder);
    if (!videoResult.success) {
      throw videoResult.errorObject ?? createError(ErrorCode.CC4002, { details: videoResult.error ?? "Video encoding failed" }, { location: { file: outputPath } });
    }
  }

  return { videoEncoder, videoResult };
}
