import type { MeshGeometry, PBRMaterial } from "cinecode/model-3d";

export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];
export type RgbaColor = readonly [number, number, number, number];
export type RgbColor = readonly [number, number, number];

export interface ProceduralTexture {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  readonly srgb: boolean;
}

export interface SceneMaterialSpec extends PBRMaterial {
  readonly id: string;
  readonly name: string;
  readonly baseColorTextureId?: string;
  readonly normalTextureId?: string;
  readonly roughnessTextureId?: string;
  readonly emissiveTextureId?: string;
  readonly emissiveStrength?: number;
  readonly clearcoat?: number;
  readonly clearcoatRoughness?: number;
  readonly uvScale?: Vec2;
  readonly rgbRole?: "none" | "fan" | "desk-led" | "keyboard" | "pc-accent" | "mouse" | "headphone" | "speaker" | "monitor-rear";
}

export interface SceneMeshNode {
  readonly id: string;
  readonly name: string;
  readonly group: string;
  readonly category: string;
  readonly geometry: MeshGeometry;
  readonly materialId: string;
  readonly matrix?: Float32Array;
  readonly spinAxis?: Vec3;
  readonly spinCenter?: Vec3;
  readonly spinSpeed?: number;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly boundsMin: Vec3;
  readonly boundsMax: Vec3;
}

export interface SceneLightSpec {
  readonly id: string;
  readonly kind: "directional" | "point";
  readonly position: Vec3;
  readonly direction?: Vec3;
  readonly color: RgbColor;
  readonly intensity: number;
  readonly radius?: number;
  readonly rgbRole?: "purple" | "cyan" | "blue" | "studio";
}

export interface CameraViewPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly position: Vec3;
  readonly target: Vec3;
  readonly fovDegrees: number;
}

export interface DeskSceneData {
  readonly nodes: readonly SceneMeshNode[];
  readonly materials: ReadonlyMap<string, SceneMaterialSpec>;
  readonly textures: ReadonlyMap<string, ProceduralTexture>;
  readonly lights: readonly SceneLightSpec[];
  readonly cameras: readonly CameraViewPreset[];
  readonly stats: {
    readonly nodeCount: number;
    readonly materialCount: number;
    readonly textureCount: number;
    readonly vertexCount: number;
    readonly triangleCount: number;
  };
}
