import type { Scene3dDescriptor } from "../scene-builder.js";
import { buildGltfDocument, type GltfExportStats } from "./glb.js";

export interface GltfExportOptions {
  readonly embedAssets?: boolean;
  readonly binUri?: string;
  readonly optimize?: boolean;
}

export interface GltfExportResult {
  readonly gltfJson: string;
  readonly binBuffer?: Buffer;
  readonly stats: GltfExportStats;
}

/** Exports a Scene3dDescriptor as ASCII glTF 2.0 JSON (embedded base64 or companion .bin). */
export function exportSceneToGltf(
  scene: Scene3dDescriptor,
  options: GltfExportOptions = {},
): GltfExportResult {
  const { json, binary, stats } = buildGltfDocument(scene);
  const embed = options.embedAssets !== false;
  const buffers = (json.buffers as Array<Record<string, unknown>>).map((b) => ({
    ...b,
    uri: embed
      ? `data:application/octet-stream;base64,${binary.toString("base64")}`
      : (options.binUri ?? `${scene.name}.bin`),
  }));
  const payload = { ...json, buffers };
  const gltfJson = options.optimize ? JSON.stringify(payload) : `${JSON.stringify(payload, null, 2)}\n`;
  return { gltfJson, binBuffer: embed ? undefined : binary, stats };
}
