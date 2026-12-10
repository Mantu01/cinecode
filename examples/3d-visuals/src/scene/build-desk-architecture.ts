import { createTessellatedGrid } from "cinecode/model-3d";
import {
  computeGeometryBounds,
  createBeveledBox,
  createBeveledLSlab,
  createCylinder,
  mergeMeshGeometries,
  translateGeometry,
} from "./geometry-kit.ts";
import type { SceneMeshNode, Vec2 } from "./types.ts";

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

export function buildDeskArchitectureNodes(): SceneMeshNode[] {
  const nodes: SceneMeshNode[] = [];

  const floorGeo = createTessellatedGrid({ width: 24, depth: 24, segmentsX: 32, segmentsZ: 32 });
  nodes.push(makeNode("studio_floor", "Studio Floor", "Environment", "Environment", floorGeo, "studio_floor", false, true));

  const deskContour: readonly Vec2[] = [
    [-0.98, -0.46],
    [-0.98, 0.34],
    [0.36, 0.34],
    [0.36, 1.24],
    [1.06, 1.24],
    [1.06, -0.46],
  ];
  const deskSlab = translateGeometry(createBeveledLSlab(deskContour, 2, 0.036, 0.005), 0, 0.732, 0);
  nodes.push(makeNode("desk_top", "L-Shaped Dark Walnut Desktop", "L-Shaped Desk", "Desk", deskSlab, "walnut_wood"));

  const frameParts = [
    translateGeometry(createBeveledBox(1.96, 0.04, 0.04, 0.002), 0.04, 0.694, -0.41),
    translateGeometry(createBeveledBox(1.26, 0.04, 0.04, 0.002), -0.31, 0.694, 0.29),
    translateGeometry(createBeveledBox(0.62, 0.04, 0.04, 0.002), 0.71, 0.694, 1.19),
    translateGeometry(createBeveledBox(0.04, 0.04, 0.74, 0.002), -0.92, 0.694, -0.06),
    translateGeometry(createBeveledBox(0.04, 0.04, 1.64, 0.002), 1.0, 0.694, 0.39),
    translateGeometry(createBeveledBox(0.04, 0.04, 0.94, 0.002), 0.41, 0.694, 0.74),
    translateGeometry(createBeveledBox(0.04, 0.04, 0.72, 0.002), -0.15, 0.694, -0.06),
  ];

  const legPositions: readonly [number, number][] = [
    [-0.92, -0.41],
    [-0.92, 0.29],
    [0.41, 1.19],
    [1.0, 1.19],
    [1.0, -0.41],
    [0.41, 0.29],
  ];
  const footParts = [];
  for (const [lx, lz] of legPositions) {
    frameParts.push(translateGeometry(createBeveledBox(0.048, 0.68, 0.048, 0.003), lx, 0.354, lz));
    footParts.push(translateGeometry(createCylinder(0.028, 0.032, 0.014, 20, 0.002), lx, 0.007, lz));
  }

  frameParts.push(translateGeometry(createBeveledBox(0.032, 0.032, 0.74, 0.002), -0.92, 0.14, -0.06));
  frameParts.push(translateGeometry(createBeveledBox(0.64, 0.032, 0.032, 0.002), 0.705, 0.14, 1.19));
  frameParts.push(translateGeometry(createBeveledBox(0.032, 0.032, 1.64, 0.002), 1.0, 0.14, 0.39));
  frameParts.push(translateGeometry(createBeveledBox(1.94, 0.032, 0.032, 0.002), 0.04, 0.14, -0.41));

  nodes.push(makeNode("desk_frame", "Desk Brushed Aluminum Frame & Legs", "L-Shaped Desk", "Desk", mergeMeshGeometries(frameParts), "brushed_aluminum"));
  nodes.push(makeNode("desk_feet", "Desk Rubber Leveling Feet", "L-Shaped Desk", "Desk", mergeMeshGeometries(footParts), "rubber_grip"));

  const trayParts = [
    translateGeometry(createBeveledBox(1.06, 0.012, 0.11, 0.002), -0.14, 0.618, -0.305),
    translateGeometry(createBeveledBox(1.06, 0.068, 0.01, 0.002), -0.14, 0.652, -0.255),
    translateGeometry(createBeveledBox(1.06, 0.068, 0.01, 0.002), -0.14, 0.652, -0.355),
    translateGeometry(createBeveledBox(0.024, 0.096, 0.024, 0.002), -0.58, 0.666, -0.305),
    translateGeometry(createBeveledBox(0.024, 0.096, 0.024, 0.002), 0.3, 0.666, -0.305),
  ];
  nodes.push(makeNode("desk_cable_tray", "Under-Desk Cable Raceway", "L-Shaped Desk", "Desk", mergeMeshGeometries(trayParts), "anodized_dark_metal"));

  const channelParts = [
    translateGeometry(createBeveledBox(1.98, 0.01, 0.016, 0.001), 0.04, 0.709, -0.442),
    translateGeometry(createBeveledBox(0.016, 0.01, 0.74, 0.001), -0.962, 0.709, -0.06),
    translateGeometry(createBeveledBox(1.3, 0.01, 0.016, 0.001), -0.31, 0.709, 0.322),
    translateGeometry(createBeveledBox(0.016, 0.01, 0.88, 0.001), 0.378, 0.709, 0.79),
    translateGeometry(createBeveledBox(0.66, 0.01, 0.016, 0.001), 0.71, 0.709, 1.222),
    translateGeometry(createBeveledBox(0.016, 0.01, 1.66, 0.001), 1.042, 0.709, 0.39),
  ];
  nodes.push(makeNode("desk_led_channels", "Under-Desk LED Channels", "Under-Desk Lighting", "Lighting", mergeMeshGeometries(channelParts), "anodized_dark_metal"));

  const ledParts = [
    translateGeometry(createBeveledBox(1.96, 0.007, 0.01, 0.002), 0.04, 0.703, -0.442),
    translateGeometry(createBeveledBox(0.01, 0.007, 0.72, 0.002), -0.962, 0.703, -0.06),
    translateGeometry(createBeveledBox(1.28, 0.007, 0.01, 0.002), -0.31, 0.703, 0.322),
    translateGeometry(createBeveledBox(0.01, 0.007, 0.86, 0.002), 0.378, 0.703, 0.79),
    translateGeometry(createBeveledBox(0.64, 0.007, 0.01, 0.002), 0.71, 0.703, 1.222),
    translateGeometry(createBeveledBox(0.01, 0.007, 1.64, 0.002), 1.042, 0.703, 0.39),
  ];
  nodes.push(makeNode("desk_led_strips", "Under-Desk RGB LED Strips", "Under-Desk Lighting", "Lighting", mergeMeshGeometries(ledParts), "rgb_desk_strip", false, false));

  return nodes;
}
