import {
  computeGeometryBounds,
  createBeveledBox,
  createCylinder,
  createFanImpeller,
  createHollowRing,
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
  spinSpec?: { axis: Vec3; center: Vec3; speed: number },
): SceneMeshNode {
  const bounds = computeGeometryBounds(geometry);
  return {
    id,
    name,
    group,
    category,
    geometry,
    materialId,
    ...(spinSpec ? { spinAxis: spinSpec.axis, spinCenter: spinSpec.center, spinSpeed: spinSpec.speed } : {}),
    castShadow,
    receiveShadow,
    boundsMin: bounds.min,
    boundsMax: bounds.max,
  };
}

export function buildGamingPcNodes(): SceneMeshNode[] {
  const nodes: SceneMeshNode[] = [];
  const pcWorld = makeTransformMatrix(0.75, 0.75, 0.68, 0, -24, 0);

  const w = 0.236;
  const h = 0.486;
  const d = 0.464;
  const hw = w * 0.5;
  const hd = d * 0.5;

  const chassisParts = [
    translateGeometry(createCylinder(0.02, 0.022, 0.02, 24, 0.002), -hw + 0.032, 0.01, -hd + 0.036),
    translateGeometry(createCylinder(0.02, 0.022, 0.02, 24, 0.002), hw - 0.032, 0.01, -hd + 0.036),
    translateGeometry(createCylinder(0.02, 0.022, 0.02, 24, 0.002), -hw + 0.032, 0.01, hd - 0.036),
    translateGeometry(createCylinder(0.02, 0.022, 0.02, 24, 0.002), hw - 0.032, 0.01, hd - 0.036),
    translateGeometry(createBeveledBox(w, 0.018, d, 0.003), 0, 0.029, 0),
    translateGeometry(createBeveledBox(w, 0.02, d, 0.003), 0, h - 0.01, 0),
    translateGeometry(createBeveledBox(0.014, h - 0.02, d, 0.003), hw - 0.007, h * 0.5, 0),
    translateGeometry(createBeveledBox(w, h - 0.02, 0.016, 0.003), 0, h * 0.5, -hd + 0.008),
    translateGeometry(createBeveledBox(w - 0.016, 0.095, d - 0.02, 0.003), 0.008, 0.085, -0.005),
    translateGeometry(createBeveledBox(0.02, h - 0.02, 0.022, 0.002), -hw + 0.01, h * 0.5, hd - 0.011),
    translateGeometry(createBeveledBox(0.02, h - 0.02, 0.022, 0.002), -hw + 0.01, h * 0.5, -hd + 0.011),
    translateGeometry(createBeveledBox(0.02, 0.022, d, 0.002), -hw + 0.01, h - 0.011, 0),
    translateGeometry(createBeveledBox(0.02, 0.022, d, 0.002), -hw + 0.01, 0.029, 0),
    translateGeometry(createBeveledBox(0.024, h - 0.02, 0.018, 0.002), hw - 0.012, h * 0.5, hd - 0.009),
    translateGeometry(createBeveledBox(w - 0.044, 0.018, 0.018, 0.002), 0, 0.029, hd - 0.009),
    translateGeometry(createBeveledBox(w - 0.044, 0.018, 0.018, 0.002), 0, h - 0.011, hd - 0.009),
  ];

  for (let i = 0; i < 12; i += 1) {
    const ly = 0.065 + i * 0.034;
    chassisParts.push(transformGeometry(createBeveledBox(w - 0.052, 0.009, 0.014, 0.001), makeTransformMatrix(0, ly, hd - 0.01, 22, 0, 0)));
  }

  for (let i = 0; i < 8; i += 1) {
    const lz = -0.14 + i * 0.038;
    chassisParts.push(translateGeometry(createBeveledBox(0.15, 0.006, 0.02, 0.001), 0, h + 0.001, lz));
  }

  chassisParts.push(translateGeometry(createBeveledBox(0.018, 0.006, 0.012, 0.001), -0.055, h + 0.001, hd - 0.036));
  chassisParts.push(translateGeometry(createBeveledBox(0.018, 0.006, 0.012, 0.001), -0.028, h + 0.001, hd - 0.036));
  chassisParts.push(translateGeometry(createCylinder(0.009, 0.009, 0.006, 20), -0.082, h + 0.001, hd - 0.036));

  nodes.push(makeNode("pc_case_chassis", "Custom Gaming PC Chassis", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries(chassisParts), pcWorld), "brushed_aluminum"));

  const powerLedLocal = translateGeometry(createHollowRing(0.008, 0.011, 0.005, 20), -0.082, h + 0.002, hd - 0.036);
  const frontAccentLocal = translateGeometry(createBeveledBox(0.006, h - 0.06, 0.008, 0.001), -hw + 0.018, h * 0.5, hd - 0.004);
  nodes.push(makeNode("pc_case_rgb_strip", "PC Case Front RGB Accent", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries([powerLedLocal, frontAccentLocal]), pcWorld), "rgb_blue", false, false));

  const moboParts = [
    translateGeometry(createBeveledBox(0.008, 0.305, 0.244, 0.002), 0.088, 0.305, -0.082),
    translateGeometry(createBeveledBox(0.022, 0.095, 0.038, 0.002), 0.072, 0.365, -0.172),
    translateGeometry(createBeveledBox(0.02, 0.034, 0.09, 0.002), 0.073, 0.422, -0.085),
    translateGeometry(createBeveledBox(0.014, 0.024, 0.09, 0.002), 0.076, 0.268, -0.08),
    translateGeometry(createBeveledBox(0.016, 0.064, 0.016, 0.002), 0.074, 0.345, 0.022),
  ];
  nodes.push(makeNode("pc_motherboard", "ATX Motherboard & VRM Heatsinks", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries(moboParts), pcWorld), "pcb_board"));

  const ramBodyParts = [
    translateGeometry(createBeveledBox(0.007, 0.132, 0.032, 0.001), 0.068, 0.352, -0.028),
    translateGeometry(createBeveledBox(0.007, 0.132, 0.032, 0.001), 0.068, 0.352, -0.008),
  ];
  const ramRgbParts = [
    translateGeometry(createBeveledBox(0.008, 0.128, 0.008, 0.001), 0.056, 0.352, -0.028),
    translateGeometry(createBeveledBox(0.008, 0.128, 0.008, 0.001), 0.056, 0.352, -0.008),
  ];
  nodes.push(makeNode("pc_ram_modules", "DDR5 RGB RAM Modules", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries(ramBodyParts), pcWorld), "brushed_aluminum"));
  nodes.push(makeNode("pc_ram_rgb", "DDR5 RAM RGB Diffusers", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries(ramRgbParts), pcWorld), "rgb_cyan", false, false));

  const pumpBlock = transformGeometry(createCylinder(0.034, 0.036, 0.038, 32, 0.004), makeTransformMatrix(0.064, 0.352, -0.095, 0, 0, 90));
  const radiator = translateGeometry(createBeveledBox(0.122, 0.028, 0.26, 0.003), 0, 0.456, -0.06);
  const tube1 = createTube(sampleCatmullRom([[0.05, 0.34, -0.072], [0.015, 0.34, -0.01], [0.005, 0.41, 0.03], [0, 0.445, 0.05]], 10), 0.007, 12);
  const tube2 = createTube(sampleCatmullRom([[0.05, 0.365, -0.072], [0.02, 0.38, -0.01], [0.01, 0.43, 0.01], [0, 0.445, 0.02]], 10), 0.007, 12);
  const aioRgb = transformGeometry(createHollowRing(0.022, 0.029, 0.005, 32), makeTransformMatrix(0.044, 0.352, -0.095, 0, 0, 90));

  nodes.push(makeNode("pc_aio_cooler", "AIO Liquid Cooler & Radiator", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries([pumpBlock, radiator, tube1, tube2]), pcWorld), "anodized_dark_metal"));
  nodes.push(makeNode("pc_aio_rgb", "CPU Pump Infinity RGB Ring", "Custom Gaming PC", "PC", transformGeometry(aioRgb, pcWorld), "rgb_purple", false, false));

  const gpuParts = [
    translateGeometry(createBeveledBox(0.126, 0.052, 0.285, 0.004), 0.022, 0.232, -0.068),
    translateGeometry(createBeveledBox(0.128, 0.006, 0.287, 0.002), 0.022, 0.26, -0.068),
  ];
  for (let i = 0; i < 3; i += 1) {
    const fz = -0.155 + i * 0.088;
    gpuParts.push(translateGeometry(createCylinder(0.036, 0.036, 0.008, 24, 0.001), 0.022, 0.204, fz));
  }
  const gpuPowerCable = createTube(sampleCatmullRom([[-0.035, 0.235, 0.015], [-0.055, 0.21, 0.03], [-0.04, 0.14, 0.035]], 8), 0.008, 12);
  const gpuRgb = translateGeometry(createBeveledBox(0.006, 0.01, 0.175, 0.002), -0.042, 0.244, -0.068);

  nodes.push(makeNode("pc_gpu", "Triple-Fan RTX Gaming GPU", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries([...gpuParts, gpuPowerCable]), pcWorld), "brushed_aluminum"));
  nodes.push(makeNode("pc_gpu_rgb", "GPU Side RGB Bar", "Custom Gaming PC", "PC", transformGeometry(gpuRgb, pcWorld), "rgb_cyan", false, false));

  const fanCentersY = [0.194, 0.308, 0.422];
  const fanRgbMats = ["rgb_purple", "rgb_cyan", "rgb_blue"] as const;
  for (let i = 0; i < 3; i += 1) {
    const fy = fanCentersY[i]!;
    const fanLocalMatrix = makeTransformMatrix(0.044, fy, 0.132, 0, -48, 0);
    const fanFrameParts = [
      translateGeometry(createBeveledBox(0.114, 0.012, 0.024, 0.002), 0, 0.051, 0),
      translateGeometry(createBeveledBox(0.114, 0.012, 0.024, 0.002), 0, -0.051, 0),
      translateGeometry(createBeveledBox(0.012, 0.114, 0.024, 0.002), -0.051, 0, 0),
      translateGeometry(createBeveledBox(0.012, 0.114, 0.024, 0.002), 0.051, 0, 0),
      transformGeometry(createHollowRing(0.049, 0.057, 0.024, 32), makeTransformMatrix(0, 0, 0, 90, 0, 0)),
    ];
    const fanFrameWorld = transformGeometry(mergeMeshGeometries(fanFrameParts), makeTransformMatrix(0, 0, 0));
    const fullMat = makeTransformMatrix(0.75, 0.75, 0.68, 0, -24, 0);
    const cMat = new Float32Array(16);
    for (let c = 0; c < 4; c += 1) {
      for (let r = 0; r < 4; r += 1) {
        let s = 0;
        for (let k = 0; k < 4; k += 1) s += fullMat[k * 4 + r]! * fanLocalMatrix[c * 4 + k]!;
        cMat[c * 4 + r] = s;
      }
    }

    const impellerLocal = transformGeometry(createFanImpeller(0.018, 0.047, 9, 0.0022, 34), makeTransformMatrix(0, 0, 0, 90, 0, 0));
    const rgbHaloLocal = transformGeometry(createHollowRing(0.046, 0.051, 0.007, 36), makeTransformMatrix(0, 0, 0.011, 90, 0, 0));

    const worldCenter: Vec3 = [cMat[12]!, cMat[13]!, cMat[14]!];
    const spinAxis: Vec3 = [cMat[8]!, cMat[9]!, cMat[10]!];

    nodes.push(makeNode(`pc_fan_${i + 1}_frame`, `RGB Cooling Fan ${i + 1} Frame`, "Custom Gaming PC", "PC Cooling", transformGeometry(fanFrameWorld, cMat), "matte_plastic"));
    nodes.push(makeNode(`pc_fan_${i + 1}_blades`, `RGB Cooling Fan ${i + 1} Impeller`, "Custom Gaming PC", "PC Cooling", transformGeometry(impellerLocal, cMat), "anodized_dark_metal", true, true, { axis: spinAxis, center: worldCenter, speed: 6.5 }));
    nodes.push(makeNode(`pc_fan_${i + 1}_rgb`, `RGB Cooling Fan ${i + 1} LED Ring`, "Custom Gaming PC", "PC Cooling", transformGeometry(rgbHaloLocal, cMat), fanRgbMats[i]!, false, false));
  }

  const thumbscrews = [
    [-hw - 0.004, 0.058, -hd + 0.032],
    [-hw - 0.004, 0.058, hd - 0.032],
    [-hw - 0.004, h - 0.036, -hd + 0.032],
    [-hw - 0.004, h - 0.036, hd - 0.032],
  ].map(([sx, sy, sz]) => transformGeometry(createCylinder(0.007, 0.007, 0.009, 16, 0.0015), makeTransformMatrix(sx!, sy!, sz!, 0, 0, 90)));

  nodes.push(makeNode("pc_glass_bolts", "Tempered Glass Thumbscrews", "Custom Gaming PC", "PC", transformGeometry(mergeMeshGeometries(thumbscrews), pcWorld), "chrome_hardware"));

  const glassGeo = translateGeometry(createBeveledBox(0.004, h - 0.044, d - 0.036, 0.0015), -hw + 0.002, h * 0.5 + 0.008, 0);
  nodes.push(makeNode("pc_glass_panel", "Tempered Glass Side Panel", "Custom Gaming PC", "PC", transformGeometry(glassGeo, pcWorld), "tempered_glass", false, true));

  return nodes;
}
