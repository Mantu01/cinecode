import type { DepthShadowMap } from "./shadows/soft-shadows.js";
import type { SoftwareTriangle } from "./software-raster.js";
import { createShadingScratch, type ShadingScratch } from "./software-lighting.js";

export type ShadowWorldTri = {
  readonly positions: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
};

export interface Model3dScratchStats {
  readonly depthBufferReuses: number;
  readonly colorBufferReuses: number;
  readonly shadowMapReuses: number;
}

/** Reusable CPU scratchpads for deterministic software PBR rendering. */
export interface Model3dScratch {
  readonly opaqueTris: SoftwareTriangle[];
  readonly blendTris: SoftwareTriangle[];
  readonly shadowTris: ShadowWorldTri[];
  readonly shadingScratch: ShadingScratch;
  getDepthBuffer(pixelCount: number): Float32Array;
  getColorBuffer(byteLength: number): Uint8ClampedArray;
  getShadowMap(resolution: number): DepthShadowMap;
  getStats(): Model3dScratchStats;
  dispose(): void;
}

export function createModel3dScratch(): Model3dScratch {
  let depthBacking = new Float32Array(0);
  let colorBacking = new Uint8ClampedArray(0);
  let shadowMap: DepthShadowMap | null = null;
  let depthReuses = 0;
  let colorReuses = 0;
  let shadowReuses = 0;
  const opaqueTris: SoftwareTriangle[] = [];
  const blendTris: SoftwareTriangle[] = [];
  const shadowTris: ShadowWorldTri[] = [];
  const shadingScratch = createShadingScratch();

  return {
    opaqueTris,
    blendTris,
    shadowTris,
    shadingScratch,

    getDepthBuffer(pixelCount) {
      if (depthBacking.length < pixelCount) {
        depthBacking = new Float32Array(pixelCount);
      } else {
        depthReuses += 1;
      }
      const view = depthBacking.length === pixelCount ? depthBacking : depthBacking.subarray(0, pixelCount);
      view.fill(1.0);
      return view;
    },

    getColorBuffer(byteLength) {
      if (colorBacking.length !== byteLength) {
        colorBacking = new Uint8ClampedArray(byteLength);
      } else {
        colorReuses += 1;
        colorBacking.fill(0);
      }
      return colorBacking;
    },

    getShadowMap(resolution) {
      const needed = resolution * resolution;
      if (!shadowMap || shadowMap.depths.length !== needed) {
        shadowMap = { depths: new Float32Array(needed).fill(1.0), resolution };
      } else {
        shadowReuses += 1;
        shadowMap.depths.fill(1.0);
      }
      return shadowMap;
    },

    getStats() {
      return {
        depthBufferReuses: depthReuses,
        colorBufferReuses: colorReuses,
        shadowMapReuses: shadowReuses,
      };
    },

    dispose() {
      depthBacking = new Float32Array(0);
      colorBacking = new Uint8ClampedArray(0);
      shadowMap = null;
      opaqueTris.length = 0;
      blendTris.length = 0;
      shadowTris.length = 0;
    },
  };
}
