import { computeSkinMatrices } from "../model-3d/skeleton/skinning.js";
import type { Mat4 } from "../model-3d/skeleton/types.js";
import { eulerToQuat, identityMatrix4, multiplyMatrices4, resolveCameraEye, trsMatrix4 } from "../model-3d/camera-math.js";
import { extractCompositionScene3d } from "../model-3d/export-scene-extract.js";
import type { PreviewServerContext } from "./server-types.js";
import type { DevNode } from "./types.js";

/** Evaluates frame-synced 3D node matrices (spin + hierarchy), camera eye, and skeletal pose at `frame`. */
export async function buildNodeSceneState(
  context: PreviewServerContext,
  node: DevNode,
  frame: number,
): Promise<Record<string, unknown> | null> {
  const comp = await context.resolveComposition(node);
  if (!comp) return null;
  const fps = comp.fps || 30;
  const time = fps > 0 ? frame / fps : 0;
  const scene = await extractCompositionScene3d(comp, context.options.rootDir, context.options.config.mediaDir ?? "./media");

  const animatedNodes: Array<{ index: number; name: string; matrix: number[]; spin?: readonly [number, number, number] }> = [];
  const visitNode = (nodeIdx: number, parentMat: Mat4): void => {
    const scNode = scene.nodes[nodeIdx];
    if (!scNode) return;
    let local: Mat4;
    if (scNode.matrix && scNode.matrix.length === 16) {
      local = new Float32Array(scNode.matrix);
    } else {
      let rot: readonly [number, number, number, number] = scNode.rotation ?? [0, 0, 0, 1];
      if (scNode.spin) rot = eulerToQuat(scNode.spin[0] * time, scNode.spin[1] * time, scNode.spin[2] * time);
      local = trsMatrix4(scNode.translation ?? [0, 0, 0], rot, scNode.scale ?? [1, 1, 1]);
    }
    const world = multiplyMatrices4(parentMat, local);
    animatedNodes.push({
      index: nodeIdx,
      name: scNode.name,
      matrix: [...world].map((n) => Number(n.toFixed(6))),
      ...(scNode.spin ? { spin: scNode.spin } : {}),
    });
    for (const childIdx of scNode.children ?? []) visitNode(childIdx, world);
  };

  for (const rootIdx of scene.rootNodes) visitNode(rootIdx, identityMatrix4());
  const firstCam = scene.cameras[0];
  const resolvedCam = resolveCameraEye(time, firstCam ? { position: [...firstCam.position], target: [...firstCam.target], fov: firstCam.fov } : undefined);

  let skeletalJoints = 0;
  if (scene.skeleton) {
    const clip = scene.skeleton.animClips.find((c) => c.name === scene.selectedClip) ?? scene.skeleton.animClips[0];
    skeletalJoints = computeSkinMatrices(scene.skeleton, { clip, time, loop: true }).size;
  }

  return {
    node: node.id,
    frame,
    time,
    fps,
    nodes: animatedNodes,
    cameras: scene.cameras.map((c, idx) => ({
      id: c.name || `cam-${idx + 1}`,
      name: c.name || `Camera ${idx + 1}`,
      position: c.position,
      target: c.target,
      fov: c.fov ?? Math.PI / 4,
    })),
    activeCamera: {
      eye: resolvedCam.eye,
      target: resolvedCam.target,
      up: resolvedCam.up,
    },
    skeletalJoints,
  };
}
