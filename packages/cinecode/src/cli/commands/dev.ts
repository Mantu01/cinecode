import { runPreviewHost, type DevCliOptions, type DevPreflightContext } from "../pipeline/preview-host.js";

export async function devCommand(
  options: DevCliOptions,
  preflightCtx?: DevPreflightContext,
): Promise<void> {
  const mode = options.preview === true || options.readonly === true ? "preview" : "dev";
  await runPreviewHost(options, mode, preflightCtx);
}

export async function previewCommand(
  options: DevCliOptions,
  preflightCtx?: DevPreflightContext,
): Promise<void> {
  await runPreviewHost({ ...options, preview: true, readonly: true }, "preview", preflightCtx);
}
