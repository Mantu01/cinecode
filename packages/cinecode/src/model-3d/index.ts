export { parseGLB, getAccessorData } from "./gltf-parser.js";
export {
  parseGLTF,
  toGLBScene,
  buildSceneGraph,
  type GLBScene,
  type SceneNode,
  type GLTFCamera,
} from "./gltf-parser.js";
export { buildSkeletonState, buildSkinBindings, parseAnimationClips } from "./skeleton/parse.js";
export { applySkinning, type SkinnedMeshResult } from "./skeleton/animateMesh.js";
export {
  computeBoneWorldMatrices,
  computeSkinMatrices,
  computeBoneWorldMatrix,
  sampleChannel,
  quatMultiply,
  quatSlerp,
  quatNormalize,
  mat4FromQuat,
  mat4FromTrs,
  multiplyMat4,
  identityMat4,
  type AnimationPlayback,
} from "./skeleton/skinning.js";
export type {
  Bone,
  AnimationChannel,
  AnimationClip,
  SkeletonState,
  SkinBinding,
  Mat4,
  Quat,
  Vec3,
  SkinnedVertexData,
  BoneTargetType,
  InterpolationMode,
} from "./skeleton/types.js";
export type {
  GLTFBuffer,
  GLTFAccessor,
  GLTFBufferView,
  GLTFMeshPrimitive,
  GLTFMesh,
  GLTFMaterial,
  GLTFNode,
  GLTFScene,
  GLTFSampler,
  GLTFTexture,
  GLTFAnimation,
  GLTFAnimationChannel,
  GLTFAnimationSampler,
  GLTFAPI,
} from "./gltf-parser.js";

export {
  decodeMetallicRoughnessTexture,
  decodeNormalMap,
  decodeCanvasNormalMap,
  decodeCanvasMetallicRoughness,
  sampleTextureAt,
  sampleChannelAt,
  sampleNormalAt,
} from "./materials/decode.js";
export {
  pbrShade,
  pbrShadeContext,
  computeVertexColors,
  resolveLight,
  toneMapAces,
} from "./materials/pbr.js";
export { DEFAULT_MATERIAL } from "./materials/types.js";
export type {
  PBRMaterial,
  PbrLight,
  PbrContext,
  PbrEnvironment,
  RgbaColor,
  RgbColor,
  DecodedMetallicRoughness,
  DecodedNormalMap,
  AlphaMode,
} from "./materials/types.js";
export { applyMaterialOverride, resolveMaterialOverrides } from "./materials/override.js";
export type { MaterialSlotOverride } from "./materials/types.js";

export {
  projectToSH,
  evalSH,
  rotateSH,
  rotateVectorByEuler,
  scaleSH,
  computeSHFromCubeMap,
} from "./environment/sh.js";
export type { SH9 } from "./environment/sh.js";
export { calculatePCSS, pcssShadowFactor, POISSON_DISK_32 } from "./shadows/soft-shadows.js";
export type { PCSSOptions, PCSSResult, PoissonDiskSample } from "./shadows/soft-shadows.js";
export type { DepthBuffer } from "./depth-pass.js";
export { linearizeDepth, calculateCoC, depthBufferToCanvas } from "./depth-pass.js";

export {
  createPrimitiveMesh,
  createIcosahedron,
  createTorusKnot,
  createHyperboloid,
  createMobiusStrip,
  createSpirographRibbon,
  createVoronoiMesh,
  buildMesh,
  computeTangents,
  type MeshGeometry,
  type PrimitiveType,
  type PrimitiveMeshOptions,
} from "./primitives/index.js";

export {
  parsePointCloud,
  parseCsvPointCloud,
  parseJsonPointCloud,
  parseXyzPointCloud,
  parsePcdPointCloud,
  PointCloudRenderer,
  PointCloudOctree,
  samplePalette,
  type PointCloudData,
  type PointCloudRenderOptions,
  type ColorPaletteName,
  type PointCloudPoint,
  type PointCloudBounds,
  type ClippingPlane,
} from "./point-cloud/index.js";

export {
  createTessellatedGrid,
  createTessellatedSphere,
  displaceMesh,
  displaceCanvas,
  createImageHeightmapSampler,
  createWaterWaveSampler,
  createPerlinHeightmapSampler,
  type HeightmapSampler,
  type WaveOctave,
  type DisplacementOptions,
  type TessellatedGridOptions,
  type TessellatedSphereOptions,
} from "./displacement.js";

export {
  RaymarchEngine,
  sphereTrace,
  computeNormal,
  computeAO,
  sdSphere,
  sdBox,
  sdRoundCylinder,
  sdTorus,
  sdCone,
  sdPlane,
  sdMandelbulb,
  sdJulia3D,
  sdMengerSponge,
  sdMetaballs,
  opUnion,
  opIntersection,
  opSubtraction,
  opSmoothUnion,
  opSmoothSubtraction,
  opSmoothIntersection,
  opRepetition,
  opLimitedRepetition,
  type SDFEvaluator,
  type RaymarchOptions,
  type RaymarchHit,
} from "./raymarch/index.js";

export { Model3dRenderer, type Render3dBackend } from "./renderer.js";
export { WebGl2Backend, tryAcquireWebGl2 } from "./webgl-backend.js";
export { renderScene3dSoftware } from "./software-pbr.js";
export { shadeSurfacePixel, type SurfaceShadingInput } from "./software-lighting.js";
export {
  rasterizeTriangles,
  renderShadowDepthPass,
  applyScreenSpaceAO,
  type SoftwareTriangle,
  type SoftwareVertex,
  type RasterPassContext,
} from "./software-raster.js";
export {
  parseHexColorRgb,
  identityMatrix4,
  multiplyMatrices4,
  perspectiveMatrix4,
  lookAtMatrix4,
  trsMatrix4,
  eulerToQuat,
  transformPointMat4,
  transformDirectionMat4,
  resolveCameraEye,
} from "./camera-math.js";
export {
  createMaterial3d,
  createScene3d,
  Scene3dBuilder,
  glbToScene3d,
  box3d,
  sphere3d,
  cylinder3d,
  cone3d,
  torus3d,
  plane3d,
  extrude3d,
  type GeneratedGeometry,
  type Scene3dDescriptor,
  type Scene3dMesh,
  type Scene3dMaterial,
  type Scene3dNode,
  type Scene3dCamera,
  type Scene3dLight,
  type Scene3dTexture,
} from "./scene-builder.js";
export { extractCompositionScene3d } from "./export-scene-extract.js";
export { exportSceneToGlb, buildGltfDocument, type GltfExportStats, type GltfDocumentResult } from "./exporters/glb.js";
export { exportSceneToGltf, type GltfExportOptions, type GltfExportResult } from "./exporters/gltf.js";
export { exportSceneToObj, type ObjExportOptions, type ObjExportResult, type ObjExportStats } from "./exporters/obj.js";
export { encodeRgbaToPng } from "./exporters/png-pack.js";
export type {
  Model3dOptions,
  CameraConfig,
  LightingConfig,
  AnimationConfig,
  SkeletalAnimationConfig,
  Point3d,
  Model3dResult,
} from "./renderer.js";
