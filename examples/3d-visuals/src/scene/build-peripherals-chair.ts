import {
  computeGeometryBounds,
  createBeveledBox,
  createCylinder,
  createHollowRing,
  createLathe,
  createSculptedLoft,
  createTube,
  makeTransformMatrix,
  mergeMeshGeometries,
  sampleCatmullRom,
  transformGeometry,
  translateGeometry,
} from "./geometry-kit.ts";
import type { SceneMeshNode, Vec2, Vec3 } from "./types.ts";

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

function buildMousepad(): SceneMeshNode[] {
  const padGeo = translateGeometry(createBeveledBox(0.92, 0.004, 0.4, 0.0015), -0.15, 0.752, 0.12);
  const rimParts = [
    translateGeometry(createBeveledBox(0.924, 0.0046, 0.004, 0.0015), -0.15, 0.7523, -0.08),
    translateGeometry(createBeveledBox(0.924, 0.0046, 0.004, 0.0015), -0.15, 0.7523, 0.32),
    translateGeometry(createBeveledBox(0.004, 0.0046, 0.404, 0.0015), -0.61, 0.7523, 0.12),
    translateGeometry(createBeveledBox(0.004, 0.0046, 0.404, 0.0015), 0.31, 0.7523, 0.12),
  ];
  return [
    makeNode("mousepad_mat", "XL Stitched Mousepad", "Peripherals", "Peripherals", padGeo, "mousepad_weave", false, true),
    makeNode("mousepad_stitch", "Mousepad Stitched Edge", "Peripherals", "Peripherals", mergeMeshGeometries(rimParts), "chair_accent_trim", false, true),
  ];
}

function createKeycapGeo(w: number, d: number, h: number): ReturnType<typeof createBeveledBox> {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const tw = hw * 0.78;
  const td = hd * 0.76;
  const baseRing: Vec3[] = [
    [-hw, 0, -hd],
    [hw, 0, -hd],
    [hw, 0, hd],
    [-hw, 0, hd],
    [-hw, 0, -hd],
  ];
  const midRing: Vec3[] = [
    [-hw * 0.92, h * 0.45, -hd * 0.9],
    [hw * 0.92, h * 0.45, -hd * 0.9],
    [hw * 0.92, h * 0.45, hd * 0.9],
    [-hw * 0.92, h * 0.45, hd * 0.9],
    [-hw * 0.92, h * 0.45, -hd * 0.9],
  ];
  const topRing: Vec3[] = [
    [-tw, h, -td],
    [tw, h, -td],
    [tw, h * 0.92, td],
    [-tw, h * 0.92, td],
    [-tw, h, -td],
  ];
  return createSculptedLoft([baseRing, midRing, topRing], true);
}

function buildMechanicalKeyboard(): SceneMeshNode[] {
  const kbWorld = makeTransformMatrix(-0.22, 0.754, 0.12, 0, 0, 0);
  const tilt = makeTransformMatrix(0, 0.015, 0, 5.5, 0, 0);

  const chassis = transformGeometry(createBeveledBox(0.366, 0.022, 0.136, 0.003), tilt);
  const switchPlate = transformGeometry(translateGeometry(createBeveledBox(0.348, 0.004, 0.118, 0.001), 0, 0.011, 0), tilt);

  const darkCaps: ReturnType<typeof createBeveledBox>[] = [];
  const accentCaps: ReturnType<typeof createBeveledBox>[] = [];
  const ledPads: ReturnType<typeof createBeveledBox>[] = [];

  const unit = 0.019;
  const gap = 0.0022;
  const rows: readonly (readonly { u: number; accent?: boolean }[])[] = [
    [{ u: 1, accent: true }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1, accent: true }, { u: 1 }],
    [{ u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 2, accent: true }, { u: 1 }],
    [{ u: 1.5 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1.5 }, { u: 1 }],
    [{ u: 1.75 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 2.25, accent: true }, { u: 1 }],
    [{ u: 2.25 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1 }, { u: 1.75 }, { u: 1, accent: true }, { u: 1 }],
    [{ u: 1.25 }, { u: 1.25 }, { u: 1.25 }, { u: 6.25, accent: true }, { u: 1 }, { u: 1 }, { u: 1, accent: true }, { u: 1, accent: true }, { u: 1, accent: true }],
  ];

  const startX = -0.152;
  const startZ = -0.048;

  rows.forEach((row, rIdx) => {
    let cursorX = startX;
    const kz = startZ + rIdx * unit;
    for (const key of row) {
      const kw = key.u * unit;
      const cx = cursorX + kw * 0.5;
      const capGeo = transformGeometry(
        translateGeometry(createKeycapGeo(kw - gap, unit - gap, 0.0085), cx, 0.013, kz),
        tilt,
      );
      if (key.accent) {
        accentCaps.push(capGeo);
      } else {
        darkCaps.push(capGeo);
      }
      ledPads.push(
        transformGeometry(
          translateGeometry(createBeveledBox(kw - 0.003, 0.003, unit - 0.003, 0.0005), cx, 0.0125, kz),
          tilt,
        ),
      );
      cursorX += kw;
    }
  });

  const cablePts = sampleCatmullRom([
    [-0.14, 0.012, -0.068],
    [-0.14, 0.008, -0.14],
    [-0.08, 0.007, -0.17],
    [0.02, 0.007, -0.17],
    [0.08, 0.007, -0.22],
    [0.08, 0.006, -0.4],
  ], 8);
  const coiledPts: Vec3[] = [];
  for (let i = 0; i <= 56; i += 1) {
    const t = i / 56;
    const ang = t * Math.PI * 2 * 10;
    coiledPts.push([-0.1 + t * 0.12, 0.01 + Math.sin(ang) * 0.009, -0.165 + Math.cos(ang) * 0.009]);
  }
  const cableGeo = mergeMeshGeometries([createTube(cablePts, 0.0032, 10), createTube(coiledPts, 0.003, 10)]);

  return [
    makeNode("keyboard_chassis", "Mechanical Keyboard CNC Case", "Mechanical Keyboard", "Peripherals", transformGeometry(mergeMeshGeometries([chassis, switchPlate]), kbWorld), "brushed_aluminum"),
    makeNode("keyboard_keycaps", "Mechanical RGB Keycaps", "Mechanical Keyboard", "Peripherals", transformGeometry(mergeMeshGeometries(darkCaps), kbWorld), "keycap_pbt"),
    makeNode("keyboard_keycaps_accent", "Mechanical Keyboard Accent Keys", "Mechanical Keyboard", "Peripherals", transformGeometry(mergeMeshGeometries(accentCaps), kbWorld), "keycap_accent"),
    makeNode("keyboard_rgb_leds", "Per-Key RGB LED Matrix", "Mechanical Keyboard", "Peripherals", transformGeometry(mergeMeshGeometries(ledPads), kbWorld), "rgb_keyboard_glow", false, false),
    makeNode("keyboard_cable", "Coiled Aviator USB-C Cable", "Mechanical Keyboard", "Peripherals", transformGeometry(cableGeo, kbWorld), "matte_plastic"),
  ];
}

function buildGamingMouse(): SceneMeshNode[] {
  const mWorld = makeTransformMatrix(0.165, 0.754, 0.12, 0, -8, 0);
  const rings: Vec3[][] = [];
  const lengthSteps = 10;
  const radialSegs = 20;

  for (let i = 0; i <= lengthSteps; i += 1) {
    const t = i / lengthSteps;
    const z = -0.062 + t * 0.124;
    const widthProfile = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.032;
    const heightProfile = Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.038;
    const ring: Vec3[] = [];
    for (let s = 0; s <= radialSegs; s += 1) {
      const a = (s / radialSegs) * Math.PI;
      const rx = Math.cos(a) * Math.max(0.003, widthProfile);
      const ry = Math.sin(a) * Math.max(0.002, heightProfile) + 0.002;
      ring.push([rx, ry, z]);
    }
    rings.push(ring);
  }

  const shell = createSculptedLoft(rings, true);
  const basePlate = translateGeometry(createBeveledBox(0.056, 0.004, 0.114, 0.002), 0, 0.002, 0);
  const wheel = transformGeometry(createCylinder(0.0085, 0.0085, 0.007, 24, 0.0015), makeTransformMatrix(0, 0.029, -0.033, 0, 0, 90));
  const wheelRgb = transformGeometry(createHollowRing(0.007, 0.009, 0.009, 24), makeTransformMatrix(0, 0.029, -0.033, 0, 0, 90));
  const palmRgb = translateGeometry(createBeveledBox(0.03, 0.004, 0.008, 0.0015), 0, 0.011, 0.052);
  const sideBtns = mergeMeshGeometries([
    translateGeometry(createBeveledBox(0.004, 0.006, 0.018, 0.001), -0.031, 0.018, -0.014),
    translateGeometry(createBeveledBox(0.004, 0.006, 0.018, 0.001), -0.031, 0.018, 0.008),
  ]);

  return [
    makeNode("mouse_body", "Wireless Gaming Mouse", "Wireless Gaming Mouse", "Peripherals", transformGeometry(mergeMeshGeometries([shell, basePlate, sideBtns]), mWorld), "matte_plastic"),
    makeNode("mouse_wheel", "Mouse Scroll Wheel", "Wireless Gaming Mouse", "Peripherals", transformGeometry(wheel, mWorld), "rubber_grip"),
    makeNode("mouse_rgb", "Mouse RGB Accents", "Wireless Gaming Mouse", "Peripherals", transformGeometry(mergeMeshGeometries([wheelRgb, palmRgb]), mWorld), "rgb_cyan", false, false),
  ];
}

function buildHeadphonesAndStand(): SceneMeshNode[] {
  const hpWorld = makeTransformMatrix(-0.80, 0.75, 0.20, 0, 32, 0);

  const standBase = translateGeometry(createCylinder(0.068, 0.072, 0.014, 36, 0.003), 0, 0.007, 0);
  const standBaseRgb = translateGeometry(createHollowRing(0.066, 0.072, 0.005, 40), 0, 0.003, 0);
  const standNeck = createTube(sampleCatmullRom([[0, 0.012, -0.025], [0, 0.14, -0.032], [0, 0.255, -0.012], [0, 0.285, 0.01]], 8), 0.009, 16);
  const standCradle = transformGeometry(createBeveledBox(0.044, 0.012, 0.058, 0.004), makeTransformMatrix(0, 0.288, 0.01, 0, 0, 0));

  const bandPts = sampleCatmullRom([
    [-0.088, 0.165, 0.01],
    [-0.086, 0.24, 0.01],
    [-0.052, 0.292, 0.01],
    [0, 0.304, 0.01],
    [0.052, 0.292, 0.01],
    [0.086, 0.24, 0.01],
    [0.088, 0.165, 0.01],
  ], 10);
  const headband = createTube(bandPts, 0.013, 14);

  const buildCup = (signX: -1 | 1) => {
    const cupMat = makeTransformMatrix(signX * 0.078, 0.125, 0.01, 0, 0, signX * 96);
    const padProfile: Vec2[] = [
      [0.022, -0.016],
      [0.038, -0.018],
      [0.048, -0.008],
      [0.048, 0.008],
      [0.036, 0.014],
      [0.022, 0.008],
      [0.022, -0.016],
    ];
    const pad = transformGeometry(createLathe(padProfile, 28), cupMat);
    const shell = transformGeometry(translateGeometry(createCylinder(0.046, 0.042, 0.024, 28, 0.004), 0, -0.022, 0), cupMat);
    const rgbTrim = transformGeometry(translateGeometry(createHollowRing(0.038, 0.043, 0.004, 32), 0, -0.034, 0), cupMat);
    const yoke = translateGeometry(createBeveledBox(0.012, 0.052, 0.018, 0.003), signX * 0.09, 0.156, 0.01);
    return { pad, shell, rgbTrim, yoke };
  };

  const leftCup = buildCup(-1);
  const rightCup = buildCup(1);

  return [
    makeNode("headphone_stand", "Brushed Aluminum Headphone Stand", "Headphones & Stand", "Audio", transformGeometry(mergeMeshGeometries([standBase, standNeck, standCradle]), hpWorld), "brushed_aluminum"),
    makeNode("headphone_stand_rgb", "Headphone Stand RGB Base Ring", "Headphones & Stand", "Audio", transformGeometry(standBaseRgb, hpWorld), "rgb_purple", false, false),
    makeNode("headphones_frame", "Studio Headphones Frame & Cups", "Headphones & Stand", "Audio", transformGeometry(mergeMeshGeometries([leftCup.shell, rightCup.shell, leftCup.yoke, rightCup.yoke]), hpWorld), "brushed_aluminum"),
    makeNode("headphones_cushions", "Headphones Plush Cushions & Band", "Headphones & Stand", "Audio", transformGeometry(mergeMeshGeometries([headband, leftCup.pad, rightCup.pad]), hpWorld), "chair_leather"),
    makeNode("headphones_rgb", "Headphones Earcup RGB Rings", "Headphones & Stand", "Audio", transformGeometry(mergeMeshGeometries([leftCup.rgbTrim, rightCup.rgbTrim]), hpWorld), "rgb_cyan", false, false),
  ];
}

function buildErgonomicChair(): SceneMeshNode[] {
  const chairWorld = makeTransformMatrix(0.06, 0, 0.96, 0, -28, 0);

  const metalParts = [
    translateGeometry(createCylinder(0.046, 0.05, 0.068, 28, 0.003), 0, 0.096, 0),
    translateGeometry(createCylinder(0.026, 0.028, 0.25, 24, 0.002), 0, 0.245, 0),
    translateGeometry(createBeveledBox(0.18, 0.048, 0.22, 0.005), 0, 0.394, 0.02),
    translateGeometry(createBeveledBox(0.11, 0.016, 0.14, 0.003), 0, 0.425, 0.22),
  ];
  const casterWheelParts = [];
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    const spokePts = sampleCatmullRom([
      [Math.cos(a) * 0.04, 0.108, Math.sin(a) * 0.04],
      [Math.cos(a) * 0.18, 0.088, Math.sin(a) * 0.18],
      [Math.cos(a) * 0.315, 0.056, Math.sin(a) * 0.315],
    ], 6);
    metalParts.push(createTube(spokePts, [0.022, 0.018, 0.015], 12));

    const wx = Math.cos(a) * 0.315;
    const wz = Math.sin(a) * 0.315;
    metalParts.push(translateGeometry(createCylinder(0.007, 0.007, 0.026, 12), wx, 0.044, wz));
    const wheelRot = makeTransformMatrix(wx + Math.sin(a) * 0.012, 0.027, wz - Math.cos(a) * 0.012, 0, (-a * 180) / Math.PI, 90);
    casterWheelParts.push(transformGeometry(createCylinder(0.027, 0.027, 0.014, 24, 0.003), wheelRot));
    casterWheelParts.push(transformGeometry(createCylinder(0.027, 0.027, 0.014, 24, 0.003), makeTransformMatrix(wx - Math.sin(a) * 0.012, 0.027, wz + Math.cos(a) * 0.012, 0, (-a * 180) / Math.PI, 90)));
  }

  const spinePts = sampleCatmullRom([
    [0, 0.425, 0.21],
    [0, 0.54, 0.255],
    [0, 0.79, 0.285],
  ], 8);
  metalParts.push(createTube(spinePts, 0.022, 14));
  metalParts.push(transformGeometry(createBeveledBox(0.11, 0.085, 0.036, 0.004), makeTransformMatrix(0, 0.79, 0.242, 10, 0, 0)));

  const seatGeo = translateGeometry(createBeveledBox(0.49, 0.088, 0.48, 0.022, 3), 0, 0.464, 0);
  const bolsterL = transformGeometry(createBeveledBox(0.082, 0.095, 0.46, 0.018, 3), makeTransformMatrix(-0.22, 0.486, 0, 0, 0, -14));
  const bolsterR = transformGeometry(createBeveledBox(0.082, 0.095, 0.46, 0.018, 3), makeTransformMatrix(0.22, 0.486, 0, 0, 0, 14));

  const backMain = transformGeometry(createBeveledBox(0.46, 0.78, 0.092, 0.024, 3), makeTransformMatrix(0, 0.87, 0.2, 10, 0, 0));
  const backWingL = transformGeometry(createBeveledBox(0.095, 0.68, 0.095, 0.02, 3), makeTransformMatrix(-0.22, 0.86, 0.175, 10, 18, -4));
  const backWingR = transformGeometry(createBeveledBox(0.095, 0.68, 0.095, 0.02, 3), makeTransformMatrix(0.22, 0.86, 0.175, 10, -18, 4));

  const lumbarPillow = transformGeometry(createBeveledBox(0.32, 0.14, 0.072, 0.025, 3), makeTransformMatrix(0, 0.61, 0.098, 10, 0, 0));
  const headPillow = transformGeometry(createBeveledBox(0.26, 0.13, 0.068, 0.024, 3), makeTransformMatrix(0, 1.155, 0.194, 12, 0, 0));

  const armMetalParts: ReturnType<typeof createBeveledBox>[] = [];
  const armPadParts: ReturnType<typeof createBeveledBox>[] = [];
  for (const signX of [-1, 1] as const) {
    const armPts = sampleCatmullRom([
      [signX * 0.17, 0.41, 0.01],
      [signX * 0.285, 0.415, 0.01],
      [signX * 0.305, 0.54, 0.01],
      [signX * 0.305, 0.642, 0.01],
    ], 6);
    armMetalParts.push(createTube(armPts, 0.016, 12));
    armPadParts.push(translateGeometry(createBeveledBox(0.088, 0.028, 0.25, 0.009, 3), signX * 0.305, 0.658, -0.015));
  }

  return [
    makeNode("chair_base_frame", "Ergonomic Chair Aluminum Base & Frame", "Ergonomic Gaming Chair", "Chair", transformGeometry(mergeMeshGeometries([...metalParts, ...armMetalParts]), chairWorld), "brushed_aluminum"),
    makeNode("chair_casters", "Ergonomic Chair Caster Wheels", "Ergonomic Gaming Chair", "Chair", transformGeometry(mergeMeshGeometries(casterWheelParts), chairWorld), "rubber_grip"),
    makeNode("chair_cushions", "Ergonomic Chair Seat & Backrest", "Ergonomic Gaming Chair", "Chair", transformGeometry(mergeMeshGeometries([seatGeo, bolsterL, bolsterR, backMain, backWingL, backWingR]), chairWorld), "chair_leather"),
    makeNode("chair_pillows", "Lumbar & Headrest Pillows", "Ergonomic Gaming Chair", "Chair", transformGeometry(mergeMeshGeometries([lumbarPillow, headPillow]), chairWorld), "chair_accent_trim"),
    makeNode("chair_armrests", "4D Adjustable Armrests", "Ergonomic Gaming Chair", "Chair", transformGeometry(mergeMeshGeometries(armPadParts), chairWorld), "rubber_grip"),
  ];
}

export function buildPeripheralsAndChairNodes(): SceneMeshNode[] {
  return [
    ...buildMousepad(),
    ...buildMechanicalKeyboard(),
    ...buildGamingMouse(),
    ...buildHeadphonesAndStand(),
    ...buildErgonomicChair(),
  ];
}
