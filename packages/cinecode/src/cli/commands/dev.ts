import { runPreviewHost, type DevCliOptions, type DevPreflightContext } from "../pipeline/preview-host.js";

export async function devCommand(
  options: DevCliOptions,
  preflightCtx?: DevPreflightContext,
): Promise<void> {
  const isPreviewFlag = options.preview === true;
  const readOnly = isPreviewFlag || options.readOnly === true || options.readonly === true;
  const mode = isPreviewFlag ? "preview" : "dev";
  await runPreviewHost({ ...options, readOnly }, mode, preflightCtx);
}

export async function previewCommand(
  options: DevCliOptions,
  preflightCtx?: DevPreflightContext,
): Promise<void> {
  await runPreviewHost({ ...options, preview: true, readOnly: true, readonly: true }, "preview", preflightCtx);
}
