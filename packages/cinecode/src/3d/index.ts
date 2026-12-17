export { parseGLB, parseGLTF, toGLBScene, buildSceneGraph, type GLBScene, type SceneNode, type GLTFCamera } from "./gltf-parser.js";
export { getAccessorData, buildGltfAnimations, decodeGltfTextures } from "./gltf-data.js";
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
  buildSkeletonState,
  buildSkinBindings,
  parseAnimationClips,
  applySkinning,
  type SkinnedMeshResult,
  type Bone,
  type AnimationChannel,
  type AnimationClip,
  type SkeletonState,
  type SkinBinding,
  type Mat4,
  type Quat,
  type Vec3,
  type SkinnedVertexData,
  type BoneTargetType,
  type InterpolationMode,
} from "./skeleton.js";
export {
  worldMatrices,
  computeSkinMatrices,
  worldMatrix,
  sampleChannel,
  quatMultiply,
  quatSlerp,
  quatNormalize,
  mat4FromQuat,
  mat4FromTrs,
  multiplyMat4,
  identityMat4,
  type AnimationPlayback,
} from "./skinning.js";

export {
  decodePbrTexture,
  decodeNormalMap,
  decodeCanvasNormals,
  decodeCanvasPbr,
  sampleTextureAt,
  sampleChannelAt,
  sampleNormalAt,
  applyMaterialOverride,
  resolveMaterialOverrides,
  DEFAULT_MATERIAL,
  type PBRMaterial,
  type PbrLight,
  type PbrContext,
  type PbrEnvironment,
  type RgbaColor,
  type RgbColor,
  type DecodedMetallicRoughness,
  type DecodedNormalMap,
  type AlphaMode,
  type MaterialSlotOverride,
} from "./materials.js";
export {
  pbrShade,
  pbrShadeContext,
  computeVertexColors,
  resolveLight,
  toneMapAces,
  modelScratch,
  type Model3dScratch,
  type Model3dScratchStats,
} from "./pbr.js";

export {
  loadCubeMap,
  loadEquirectangular,
  renderSkybox,
  proceduralSkybox,
  type CubeFace,
  type CubeTexture,
  type CubeFacePaths,
  type SkyboxOptions,
} from "./env-maps.js";
export {
  projectToSH,
  evalSH,
  rotateSH,
  rotateEuler,
  scaleSH,
  computeSHFromCubeMap,
  evaluateSHIrradiance,
  sampleEnvMap,
  type SH9,
  type SphericalHarmonics3,
  type EnvironmentOptions,
  type EnvironmentSample,
} from "./env-lighting.js";
export {
  pcssShadow,
  POISSON_DISK_32,
  linearizeDepth,
  calculateCoC,
  depthToCanvas,
  type PCSSOptions,
  type PCSSResult,
  type PoissonDiskSample,
  type DepthBuffer,
} from "./shadows.js";

export {
  primitiveMesh,
  icosahedron,
  torusKnot,
  hyperboloidMesh,
  mobiusStrip,
  spirograph,
  voronoiMesh,
  gridMesh,
  buildMesh,
  computeTangents,
  type MeshGeometry,
  type GridMeshOptions,
  type PrimitiveType,
  type PrimitiveMeshOptions,
} from "./primitives.js";

export {
  Model3dRenderer,
  type Render3dBackend,
  type Model3dOptions,
  type CameraConfig,
  type LightingConfig,
  type AnimationConfig,
  type SkeletalAnimationConfig,
  type Point3d,
  type Model3dResult,
} from "./renderer.js";
export { WebGl2Backend, tryAcquireWebGl2 } from "./webgl.js";
export { renderScene3d } from "./software-pbr.js";
export { shadeSurfacePixel, type SurfaceShadingInput } from "./software-lighting.js";
export { rasterizeTriangles, shadowPass, applySsao, type SoftwareTriangle, type SoftwareVertex, type RasterPassContext } from "./software-raster.js";
export {
  parseHexColor,
  perspectiveMatrix4,
  lookAtMatrix4,
  eulerToQuat,
  transformPointMat4,
  transformDirectionMat4,
  resolveCameraEye,
} from "./camera-math.js";
export {
  createMaterial3d,
  scene3d,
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
export { extractScene, exportObj, type ObjExportOptions, type ObjExportResult, type ObjExportStats } from "./export-obj.js";
export { exportGlb, exportGltf, buildGltf, type GltfExportStats, type GltfDocumentResult, type GltfExportOptions, type GltfExportResult } from "./export-glb.js";

export { extrudeTextGeometry, clearText3d, chamferProfileOffset, type MeshData, type Text3dStyle, type ExtrudeOptions, type ChamferProfile } from "./text-mesh.js";
export { extrudeVectorText, textStyle3d, shadeColor, type TextExtrusionOptions, type Text3DMaterial } from "./text-extrude.js";
export { renderTextMesh, projectMeshBounds, extrudeTextMesh, type Text3dRenderOptions } from "./text-render.js";
