import type { Clip, Composition } from "../../core/types/index.js";

export interface CompositionInventorySummary {
  readonly clipInventory: { readonly total: number; readonly byType: Readonly<Record<string, number>> };
  readonly materials3d: {
    readonly modelCount: number;
    readonly text3dCount: number;
    readonly multiCameraCount: number;
    readonly materialOverrides: number;
    readonly cameras: number;
    readonly lightingRigs: number;
    readonly animatedClips: number;
  };
  readonly audioBuses: {
    readonly trackCount: number;
    readonly audioClipCount: number;
    readonly soundClipCount: number;
    readonly ttsClipCount: number;
    readonly placementCount: number;
    readonly sidechains: number;
    readonly sampleRate: number;
    readonly channels: number;
    readonly spatialClips: number;
  };
}

export function summarizeCompositionInventory(composition: Composition): CompositionInventorySummary {
  const byType: Record<string, number> = {};
  let total = 0;
  let modelCount = 0;
  let text3dCount = 0;
  let multiCameraCount = 0;
  let materialOverrides = 0;
  let cameras = 0;
  let lightingRigs = 0;
  let animatedClips = 0;
  let audioClipCount = 0;
  let soundClipCount = 0;
  let ttsClipCount = 0;
  let spatialClips = 0;

  const visit = (clip: Clip): void => {
    total += 1;
    byType[clip.type] = (byType[clip.type] ?? 0) + 1;
    if (clip.type === "group") {
      for (const child of clip.children) visit(child);
    } else if (clip.type === "model3d") {
      modelCount += 1;
      materialOverrides += clip.materialOverrides?.length ?? 0;
      if (clip.camera) cameras += 1;
      if (clip.lighting) lightingRigs += 1;
      if (clip.animation) animatedClips += 1;
    } else if (clip.type === "text3d") {
      text3dCount += 1;
    } else if (clip.type === "multiCamera") {
      multiCameraCount += 1;
      materialOverrides += clip.materialOverrides?.length ?? 0;
      cameras += Object.keys(clip.cameras).length;
      if (clip.lighting) lightingRigs += 1;
      if (clip.animation) animatedClips += 1;
    } else if (clip.type === "audio") {
      audioClipCount += 1;
      if (clip.position3d) spatialClips += 1;
    } else if (clip.type === "sound") {
      soundClipCount += 1;
      if (clip.position3d) spatialClips += 1;
    } else if (clip.type === "tts") {
      ttsClipCount += 1;
      if (clip.position3d) spatialClips += 1;
    }
  };

  for (const track of composition.rootTimeline.tracks) {
    for (const clip of track.clips) visit(clip as Clip);
  }

  return {
    clipInventory: { total, byType },
    materials3d: { modelCount, text3dCount, multiCameraCount, materialOverrides, cameras, lightingRigs, animatedClips },
    audioBuses: {
      trackCount: composition.rootTimeline.tracks.filter((t) => t.kind === "audio").length,
      audioClipCount,
      soundClipCount,
      ttsClipCount,
      placementCount: composition.audioPlacements?.length ?? 0,
      sidechains: composition.audio?.sidechains?.length ?? 0,
      sampleRate: composition.audio?.sampleRate ?? 48000,
      channels: composition.audio?.channels ?? 2,
      spatialClips,
    },
  };
}
