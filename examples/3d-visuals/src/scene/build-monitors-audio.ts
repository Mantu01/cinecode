import { createIcosahedron } from "cinecode/model-3d";
import {
  computeGeometryBounds,
  createBeveledBox,
  createCurvedPanel,
  createCylinder,
  createHollowRing,
  createLathe,
  createTube,
  makeTransformMatrix,
  mergeMeshGeometries,
  sampleCatmullRom,
  transformGeometry,
  translateGeometry,
} from "./geometry-kit.ts";
import type { SceneMeshNode, Vec3 } from "./types.ts";

function makeNode(
  id: string,
  name: string,
  group: string,
  category: string,
  geometry: ReturnType<typeof createBeveledBox>,
  materialId: string,
  castShadow = true,
  receiveShadow = true,
): SceneMeshNode {
  const bounds = computeGeometryBounds(geometry);
  return {
    id,
    name,
    group,
    category,
    geometry,
    materialId,
    castShadow,
    receiveShadow,
    boundsMin: bounds.min,
    boundsMax: bounds.max,
  };
}

function buildCurvedMonitor(
  side: "left" | "right",
  center: Vec3,
  yawDeg: number,
): { nodes: SceneMeshNode[]; vesaWorldPos: Vec3 } {
  const nodes: SceneMeshNode[] = [];
  const prefix = side === "left" ? "monitor_left" : "monitor_right";
  const label = side === "left" ? "Left 32\" Curved Monitor" : "Right 32\" Curved Monitor";
  const screenMat = side === "left" ? "screen_left_mat" : "screen_right_mat";

  const panelW = 0.708;
  const panelH = 0.398;
  const curveR = 1.5;

  const screenGeoLocal = translateGeometry(createCurvedPanel(panelW, panelH, 0.004, curveR, 36, 16), 0, 0, 0.009);

  const housingParts = [
    translateGeometry(createCurvedPanel(panelW + 0.016, panelH + 0.018, 0.014, curveR + 0.012, 36, 14), 0, -0.002, -0.002),
    translateGeometry(createBeveledBox(0.722, 0.014, 0.018, 0.002), 0, -panelH * 0.5 - 0.006, 0.004),
    translateGeometry(createBeveledBox(0.14, 0.14, 0.022, 0.004), 0, 0, -0.018),
  ];

  const rearSpine = transformGeometry(
    createCylinder(0.072, 0.076, 0.012, 32, 0.002),
    makeTransformMatrix(0, 0, -0.014, 90, 0, 0),
  );
  housingParts.push(rearSpine);

  const rgbRingLocal = transformGeometry(
    createHollowRing(0.062, 0.072, 0.006, 40),
    makeTransformMatrix(0, 0, -0.021, 90, 0, 0),
  );

  const worldMat = makeTransformMatrix(center[0], center[1], center[2], -4, yawDeg, 0);

  nodes.push(makeNode(`${prefix}_housing`, `${label} Chassis`, "Curved 32\" Monitors", "Monitors", transformGeometry(mergeMeshGeometries(housingParts), worldMat), "brushed_aluminum"));
  nodes.push(makeNode(`${prefix}_screen`, `${label} OLED Panel`, "Curved 32\" Monitors", "Monitors", transformGeometry(screenGeoLocal, worldMat), screenMat, false, true));
  nodes.push(makeNode(`${prefix}_rgb`, `${label} Rear RGB Ring`, "Curved 32\" Monitors", "Monitors", transformGeometry(rgbRingLocal, worldMat), side === "left" ? "rgb_purple" : "rgb_cyan", false, false));

  const m02 = worldMat[8]!, m12 = worldMat[9]!, m22 = worldMat[10]!;
  const vesaWorldPos: Vec3 = [
    center[0] + m02 * -0.032,
    center[1] + m12 * -0.032,
    center[2] + m22 * -0.032,
  ];

  return { nodes, vesaWorldPos };
}

function buildMonitorArm(leftVesa: Vec3, rightVesa: Vec3): SceneMeshNode[] {
  const poleX = -0.15;
  const poleZ = -0.43;

  const clampParts = [
    translateGeometry(createBeveledBox(0.11, 0.014, 0.09, 0.003), poleX, 0.757, -0.425),
    translateGeometry(createBeveledBox(0.11, 0.088, 0.016, 0.003), poleX, 0.72, -0.468),
    translateGeometry(createBeveledBox(0.11, 0.014, 0.08, 0.003), poleX, 0.684, -0.43),
    translateGeometry(createCylinder(0.009, 0.009, 0.044, 16), poleX, 0.662, -0.42),
    translateGeometry(createCylinder(0.022, 0.022, 0.014, 20, 0.003), poleX, 0.638, -0.42),
    translateGeometry(createCylinder(0.022, 0.022, 0.42, 28, 0.003), poleX, 0.97, poleZ),
    translateGeometry(createCylinder(0.032, 0.032, 0.038, 28, 0.003), poleX, 1.045, poleZ),
  ];

  const buildArmBranch = (targetVesa: Vec3, dirSign: -1 | 1) => {
    const collarPos: Vec3 = [poleX + dirSign * 0.024, 1.045, poleZ + 0.012];
    const elbowPos: Vec3 = [
      (collarPos[0] + targetVesa[0]) * 0.5 + dirSign * 0.03,
      1.01,
      poleZ + 0.07,
    ];
    const wristPos: Vec3 = [targetVesa[0], targetVesa[1], targetVesa[2] - 0.032];

    const lowerPts = sampleCatmullRom([collarPos, [collarPos[0] + dirSign * 0.06, collarPos[1] - 0.02, collarPos[2] + 0.02], elbowPos], 8);
    const upperPts = sampleCatmullRom([elbowPos, [elbowPos[0] + (wristPos[0] - elbowPos[0]) * 0.55, elbowPos[1] + 0.055, elbowPos[2] + 0.04], wristPos], 8);

    return [
      createTube(lowerPts, 0.016, 14),
      createTube(upperPts, 0.014, 14),
      translateGeometry(createCylinder(0.022, 0.022, 0.046, 20, 0.002), elbowPos[0], elbowPos[1], elbowPos[2]),
      translateGeometry(createCylinder(0.018, 0.018, 0.036, 18, 0.002), wristPos[0], wristPos[1], wristPos[2]),
      transformGeometry(createBeveledBox(0.115, 0.115, 0.012, 0.002), makeTransformMatrix(targetVesa[0], targetVesa[1], targetVesa[2], -4, -dirSign * 16, 0)),
    ];
  };

  const armGeo = mergeMeshGeometries([
    ...clampParts,
    ...buildArmBranch(leftVesa, -1),
    ...buildArmBranch(rightVesa, 1),
  ]);

  return [makeNode("monitor_arm_assembly", "Adjustable Dual Monitor Arm", "Curved 32\" Monitors", "Monitors", armGeo, "brushed_aluminum")];
}

function buildSpeaker(side: "left" | "right", pos: Vec3, yawDeg: number): SceneMeshNode[] {
  const prefix = side === "left" ? "speaker_left" : "speaker_right";
  const label = side === "left" ? "Left Studio Speaker" : "Right Studio Speaker";
  const mat = makeTransformMatrix(pos[0], pos[1], pos[2], 0, yawDeg, 0);

  const pad = translateGeometry(createBeveledBox(0.11, 0.012, 0.138, 0.003), 0, 0.006, 0);
  const cabinetBase = transformGeometry(createBeveledBox(0.116, 0.194, 0.146, 0.008, 3), makeTransformMatrix(0, 0.109, 0, -4, 0, 0));

  const wooferConeProfile = [
    [0.001, 0.008],
    [0.012, 0.009],
    [0.014, 0.004],
    [0.036, 0.013],
    [0.042, 0.015],
    [0.045, 0.011],
    [0.048, 0.011],
  ] as const;
  const wooferGeo = transformGeometry(createLathe(wooferConeProfile, 32), makeTransformMatrix(0, 0.088, 0.068, 86, 0, 0));
  const wooferTrim = transformGeometry(createHollowRing(0.044, 0.05, 0.006, 36), makeTransformMatrix(0, 0.088, 0.072, 86, 0, 0));

  const tweeterDome = transformGeometry(createIcosahedron({ radius: 0.013, subdivisions: 2 }), makeTransformMatrix(0, 0.165, 0.071, 0, 0, 0, 1, 1, 0.65));
  const tweeterWaveguide = transformGeometry(createHollowRing(0.015, 0.028, 0.007, 32), makeTransformMatrix(0, 0.165, 0.074, 86, 0, 0));

  const volKnob = transformGeometry(createCylinder(0.011, 0.011, 0.012, 24, 0.002), makeTransformMatrix(0.036, 0.035, 0.075, 86, 0, 0));
  const rearPort = transformGeometry(createHollowRing(0.016, 0.022, 0.01, 24), makeTransformMatrix(0, 0.145, -0.074, 90, 0, 0));
  const ledRing = translateGeometry(createBeveledBox(0.104, 0.005, 0.132, 0.002), 0, 0.014, 0);

  return [
    makeNode(`${prefix}_pad`, `${label} Isolation Pad`, "Studio Speakers", "Audio", transformGeometry(pad, mat), "rubber_grip"),
    makeNode(`${prefix}_cabinet`, `${label} Cabinet`, "Studio Speakers", "Audio", transformGeometry(cabinetBase, mat), "brushed_aluminum"),
    makeNode(`${prefix}_drivers`, `${label} Woofer & Tweeter`, "Studio Speakers", "Audio", transformGeometry(mergeMeshGeometries([wooferGeo, tweeterDome]), mat), "speaker_cone"),
    makeNode(`${prefix}_trim`, `${label} Waveguide Trim`, "Studio Speakers", "Audio", transformGeometry(mergeMeshGeometries([wooferTrim, tweeterWaveguide, volKnob, rearPort]), mat), "chrome_hardware"),
    makeNode(`${prefix}_rgb`, `${label} Ambient Ring`, "Studio Speakers", "Audio", transformGeometry(ledRing, mat), side === "left" ? "rgb_cyan" : "rgb_purple", false, false),
  ];
}

export function buildMonitorsAndAudioNodes(): SceneMeshNode[] {
  const left = buildCurvedMonitor("left", [-0.495, 1.075, -0.235], 15);
  const right = buildCurvedMonitor("right", [0.195, 1.075, -0.235], -15);
  const arm = buildMonitorArm(left.vesaWorldPos, right.vesaWorldPos);
  const spkLeft = buildSpeaker("left", [-0.90, 0.75, -0.03], 24);
  const spkRight = buildSpeaker("right", [0.60, 0.75, -0.03], -24);
  return [...left.nodes, ...right.nodes, ...arm, ...spkLeft, ...spkRight];
}
