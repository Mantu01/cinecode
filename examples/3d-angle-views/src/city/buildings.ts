import type { CameraState, Ctx, Rgb, Vec3 } from "../engine/math.ts";
import {
  HAZE_COLOR,
  SUN_COLOR,
  SUN_DIR,
  cameraDepth,
  css,
  dot,
  fillPolygon,
  hash,
  hazeForDistance,
  mixRgb,
  pointInPolygon,
  projectPoint,
  projectPolygon,
  scaleRgb,
  sunlitColor,
} from "../engine/math.ts";
import { drawBox3d, drawLine3d } from "../engine/draw3d.ts";
import { ALL_BUILDINGS, type Building } from "./layout.ts";
import type { Face } from "./building-parts.ts";
import {
  drawAffineText,
  drawBalcony,
  drawSideDetails,
  drawShopfront,
  drawWindow,
  pointOnFace,
  quadOnFace,
} from "./building-parts.ts";

function makeFaces(b: Building): Face[] {
  const h = b.height;
  const zMin = Math.min(b.zFront, b.zBack);
  const zMax = Math.max(b.zFront, b.zBack);
  const depth = zMax - zMin;
  const width = b.x1 - b.x0;
  const faces: Face[] = [];
  if (!b.far) {
    const nz = -b.side;
    const leftToRight = nz > 0;
    const originX = leftToRight ? b.x0 : b.x1;
    const ux = leftToRight ? width : -width;
    faces.push({
      kind: "front",
      normal: [0, 0, nz],
      originBottom: [originX, 0, b.zFront],
      uVec: [ux, 0, 0],
      width,
      height: h,
      corners: [
        [originX, 0, b.zFront],
        [originX + ux, 0, b.zFront],
        [originX + ux, h, b.zFront],
        [originX, h, b.zFront],
      ],
    });
  }
  faces.push({
    kind: "sideX0",
    normal: [-1, 0, 0],
    originBottom: [b.x0, 0, zMin],
    uVec: [0, 0, depth],
    width: depth,
    height: h,
    corners: [
      [b.x0, 0, zMin],
      [b.x0, 0, zMax],
      [b.x0, h, zMax],
      [b.x0, h, zMin],
    ],
  });
  faces.push({
    kind: "sideX1",
    normal: [1, 0, 0],
    originBottom: [b.x1, 0, zMax],
    uVec: [0, 0, -depth],
    width: depth,
    height: h,
    corners: [
      [b.x1, 0, zMax],
      [b.x1, 0, zMin],
      [b.x1, h, zMin],
      [b.x1, h, zMax],
    ],
  });
  if (b.far) {
    const nz = b.zFront < b.zBack ? 1 : -1;
    faces.push({
      kind: "front",
      normal: [0, 0, -nz],
      originBottom: [b.x0, 0, b.zFront],
      uVec: [width, 0, 0],
      width,
      height: h,
      corners: [
        [b.x0, 0, b.zFront],
        [b.x1, 0, b.zFront],
        [b.x1, h, b.zFront],
        [b.x0, h, b.zFront],
      ],
    });
    faces.push({
      kind: "back",
      normal: [0, 0, nz],
      originBottom: [b.x1, 0, b.zBack],
      uVec: [-width, 0, 0],
      width,
      height: h,
      corners: [
        [b.x1, 0, b.zBack],
        [b.x0, 0, b.zBack],
        [b.x0, h, b.zBack],
        [b.x1, h, b.zBack],
      ],
    });
  }
  return faces;
}

interface FaceView {
  readonly face: Face;
  readonly depth: number;
  readonly dist: number;
}

function visibleFaces(b: Building, cam: CameraState): FaceView[] {
  const out: FaceView[] = [];
  for (const face of makeFaces(b)) {
    const center: Vec3 = [
      (face.corners[0][0] + face.corners[1][0] + face.corners[2][0] + face.corners[3][0]) * 0.25,
      b.height * 0.5,
      (face.corners[0][2] + face.corners[1][2] + face.corners[2][2] + face.corners[3][2]) * 0.25,
    ];
    const toCam: Vec3 = [cam.pos[0] - center[0], cam.pos[1] - center[1], cam.pos[2] - center[2]];
    if (dot(face.normal, toCam) <= 0) continue;
    const dist = Math.hypot(toCam[0], toCam[1], toCam[2]);
    const depth = cameraDepth(cam, center);
    const radius = Math.hypot(face.width, face.height) * 0.5;
    if (depth + radius < cam.near) continue;
    out.push({ face, depth, dist });
  }
  out.sort((a, b) => b.depth - a.depth);
  return out;
}

function drawFaceBase(ctx: Ctx, cam: CameraState, b: Building, fv: FaceView): boolean {
  const { face, dist } = fv;
  const haze = b.far ? Math.min(0.68, hazeForDistance(dist) + 0.12) : hazeForDistance(dist);
  const proj = projectPolygon(cam, face.corners);
  if (proj.length < 3) return false;
  const ndl = Math.max(0, dot(face.normal, SUN_DIR));
  const base = sunlitColor(b.palette.base, face.normal, haze, face.kind === "front" ? 0.03 : -0.02);
  const top = mixRgb(scaleRgb(base, 1.06), HAZE_COLOR, haze * 0.35);
  const bottom = mixRgb(scaleRgb(base, 0.87), HAZE_COLOR, haze * 0.25);
  const topP = projectPoint(cam, pointOnFace(face, 0.5, b.height));
  const botP = projectPoint(cam, pointOnFace(face, 0.5, 0));
  if (topP && botP) {
    const g = ctx.createLinearGradient(topP.x, topP.y, botP.x, botP.y);
    g.addColorStop(0, css(mixRgb(top, SUN_COLOR, 0.08 * ndl)));
    g.addColorStop(0.55, css(base));
    g.addColorStop(1, css(bottom));
    fillPolygon(ctx, proj, g);
  } else {
    fillPolygon(ctx, proj, css(base));
  }
  return true;
}

function drawFrontFace(ctx: Ctx, cam: CameraState, b: Building, fv: FaceView): void {
  const { face, dist } = fv;
  const haze = hazeForDistance(dist);
  if (b.style === "glass") drawGlassCurtain(ctx, cam, b, face, haze);
  else drawMasonryGrid(ctx, cam, b, face, haze);
  if (b.shop) {
    drawShopfront(ctx, cam, b, face, haze);
  } else {
    drawLobby(ctx, cam, b, face, haze);
  }
  const trim = css(sunlitColor(b.palette.trim, face.normal, haze, 0.05));
  fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, 0, 1, b.groundH - 0.22, b.groundH)), trim);
  if (b.cornice) {
    const cornTop = sunlitColor(scaleRgb(b.palette.trim, 1.05), face.normal, haze, 0.08);
    const cornBot = sunlitColor(scaleRgb(b.palette.trim, 0.8), face.normal, haze, -0.05);
    const p = projectPolygon(cam, quadOnFace(face, 0, 1, b.height - 0.46, b.height));
    const hz = hazeForDistance(dist);
    const topP = projectPoint(cam, pointOnFace(face, 0.5, b.height));
    const botP = projectPoint(cam, pointOnFace(face, 0.5, b.height - 0.46));
    if (topP && botP) {
      const g = ctx.createLinearGradient(topP.x, topP.y, botP.x, botP.y);
      g.addColorStop(0, css(cornTop));
      g.addColorStop(1, css(cornBot));
      fillPolygon(ctx, p, g);
    } else fillPolygon(ctx, p, css(cornTop));
    fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, 0, 1, b.height - 0.58, b.height - 0.46)), `rgba(32,28,26,${(0.24 - hz * 0.1).toFixed(3)})`);
  }
  if (b.fins && b.style !== "glass") {
    const finCol = css(sunlitColor(b.palette.accent, face.normal, haze, 0.03), 0.92);
    const margin = 0.6 / face.width;
    for (let i = 0; i <= b.bays; i += 1) {
      const s = margin + ((1 - 2 * margin) * i) / b.bays;
      const w = 0.075 / face.width;
      fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, Math.max(0, s - w), Math.min(1, s + w), b.groundH, b.height - 0.5)), finCol);
    }
  }
}

function drawMasonryGrid(ctx: Ctx, cam: CameraState, b: Building, face: Face, haze: number): void {
  const margin = 0.62 / face.width;
  const usable = 1 - margin * 2;
  const bayS = usable / b.bays;
  const litProb = b.side < 0 ? 0.15 : 0.3;
  for (let floor = 0; floor < b.floors; floor += 1) {
    const yBase = b.groundH + floor * b.floorH;
    const y0 = yBase + b.floorH * 0.24;
    const y1 = yBase + b.floorH * 0.78;
    for (let bay = 0; bay < b.bays; bay += 1) {
      const s0 = margin + bay * bayS + bayS * 0.2;
      const s1 = s0 + bayS * 0.6;
      drawWindow(ctx, cam, b, face, s0, s1, y0, y1, floor, bay, haze, litProb, false);
    }
  }
  if (b.balconies) {
    for (let floor = 1; floor < b.floors; floor += 2) {
      const y = b.groundH + floor * b.floorH + b.floorH * 0.24 - 0.06;
      for (let bay = 0; bay + 1 < b.bays; bay += 2) {
        const s0 = margin + bay * bayS + bayS * 0.08;
        const s1 = margin + (bay + 2) * bayS - bayS * 0.08;
        drawBalcony(ctx, cam, b, face, s0, s1, y, haze);
      }
    }
  }
}

function drawGlassCurtain(ctx: Ctx, cam: CameraState, b: Building, face: Face, haze: number): void {
  const margin = 0.22 / face.width;
  const usable = 1 - margin * 2;
  const bayS = usable / b.bays;
  const litProb = b.side < 0 ? 0.06 : 0.16;
  for (let floor = 0; floor < b.floors; floor += 1) {
    const yBase = b.groundH + floor * b.floorH;
    const y0 = yBase + b.floorH * 0.08;
    const y1 = yBase + b.floorH * 0.9;
    for (let bay = 0; bay < b.bays; bay += 1) {
      const s0 = margin + bay * bayS + bayS * 0.035;
      const s1 = s0 + bayS * 0.93;
      drawWindow(ctx, cam, b, face, s0, s1, y0, y1, floor, bay, haze, litProb, true);
    }
  }
  const frameCol = css(sunlitColor(b.palette.frame, face.normal, haze, 0.02), 0.94);
  for (let floor = 0; floor <= b.floors; floor += 1) {
    const y = b.groundH + floor * b.floorH;
    if (y > b.height - 0.3) continue;
    fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, 0, 1, y - 0.11, y + 0.11)), frameCol);
  }
  for (let bay = 0; bay <= b.bays; bay += 1) {
    const s = margin + bay * bayS;
    const w = 0.055 / face.width;
    fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, Math.max(0, s - w), Math.min(1, s + w), b.groundH, b.height - 0.4)), frameCol);
  }
  const bandY = b.height - 0.45;
  fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, 0, 1, bandY, b.height)), css(sunlitColor(b.palette.trim, face.normal, haze, 0.08)));
}

function drawLobby(ctx: Ctx, cam: CameraState, b: Building, face: Face, haze: number): void {
  const margin = 0.8 / face.width;
  const glass = projectPolygon(cam, quadOnFace(face, margin, 1 - margin, 0.32, 3.05));
  fillPolygon(ctx, glass, css(mixRgb(b.palette.glassA, [50, 46, 42], 0.5), 0.85));
  const proj = glass;
  const frame = css(sunlitColor(b.palette.frame, face.normal, haze, 0));
  for (let i = 1; i < 4; i += 1) {
    const s = margin + ((1 - 2 * margin) * i) / 4;
    const a = projectPoint(cam, pointOnFace(face, s, 0.32));
    const c = projectPoint(cam, pointOnFace(face, s, 3.05));
    if (!a || !c) continue;
    ctx.save();
    ctx.strokeStyle = frame;
    ctx.lineWidth = Math.max(1.2, (0.06 * cam.focal) / ((a.depth + c.depth) * 0.5));
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
    ctx.restore();
  }
  const doorGlow = projectPolygon(cam, quadOnFace(face, 0.44, 0.56, 0.32, 2.5));
  fillPolygon(ctx, doorGlow, css(mixRgb(b.palette.lit, [60, 44, 36], 0.42), 0.8));
  if (proj.length < 3) return;
  fillPolygon(ctx, projectPolygon(cam, quadOnFace(face, margin, 1 - margin, 0.28, 0.4)), frame);
}

function drawBladeSign(ctx: Ctx, cam: CameraState, b: Building): void {
  if (!b.shop || !b.bladeSign) return;
  const nz = -b.side;
  const cx = b.x0 + 0.95;
  const cy = 4.9;
  const cz = b.zFront + nz * 0.62;
  const dist = Math.hypot(cx - cam.pos[0], cy - cam.pos[1], cz - cam.pos[2]);
  if (dist > 46) return;
  const bg = sunlitColor(b.shop.signBg, [nz > 0 ? 0.3 : -0.3, 0.1, nz * 0.6], hazeForDistance(dist), 0.02);
  drawBox3d(ctx, cam, { center: [cx, cy, cz], size: [0.14, 1.25, 0.92], color: bg, topColor: bg });
  drawLine3d(ctx, cam, [cx, cy + 0.62, b.zFront], [cx, cy + 0.62, cz], css(b.palette.frame, 0.8), 0.06);
  const motif = sunlitColor(b.shop.signFg, [0, 0, nz], hazeForDistance(dist), 0.1);
  for (const side of [-1, 1]) {
    const x = cx + side * 0.075;
    const z0 = cz - 0.32;
    const z1 = cz + 0.32;
    const quad: Vec3[] = [
      [x, cy - 0.36, side * nz > 0 ? z0 : z1],
      [x, cy - 0.36, side * nz > 0 ? z1 : z0],
      [x, cy + 0.36, side * nz > 0 ? z1 : z0],
      [x, cy + 0.36, side * nz > 0 ? z0 : z1],
    ];
    const proj = projectPolygon(cam, quad);
    fillPolygon(ctx, proj, css(motif, 0.85));
  }
}

function drawBillboard(ctx: Ctx, cam: CameraState, b: Building): void {
  const bb = b.billboard;
  if (!bb) return;
  const nz = -b.side;
  const leftToRight = nz > 0;
  const width = Math.min(6.2, b.x1 - b.x0 - 1.8);
  const height = 2.55;
  const xCenter = (b.x0 + b.x1) * 0.5;
  const xStart = xCenter - width * 0.5;
  const xEnd = xCenter + width * 0.5;
  const z = b.zFront + nz * 0.35;
  const y0 = b.height + 1.05;
  const y1 = y0 + height;
  const tl3: Vec3 = [leftToRight ? xStart : xEnd, y1, z];
  const tr3: Vec3 = [leftToRight ? xEnd : xStart, y1, z];
  const bl3: Vec3 = [leftToRight ? xStart : xEnd, y0, z];
  const br3: Vec3 = [leftToRight ? xEnd : xStart, y0, z];
  const tl = projectPoint(cam, tl3);
  const tr = projectPoint(cam, tr3);
  const bl = projectPoint(cam, bl3);
  const br = projectPoint(cam, br3);
  if (!tl || !tr || !bl || !br) return;
  const dist = Math.hypot(xCenter - cam.pos[0], y0 - cam.pos[1], z - cam.pos[2]);
  const haze = hazeForDistance(dist);
  const frame = sunlitColor(b.palette.frame, [0, 0, nz], haze, 0.04);
  const fx0 = Math.min(xStart, xEnd) - 0.12;
  const fx1 = Math.max(xStart, xEnd) + 0.12;
  fillPolygon(ctx, projectPolygon(cam, [
    [fx0, y0 - 0.12, z], [fx1, y0 - 0.12, z],
    [fx1, y1 + 0.12, z], [fx0, y1 + 0.12, z],
  ]), css(frame));
  const g = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
  g.addColorStop(0, css(mixRgb(bb.bgA, HAZE_COLOR, haze * 0.5)));
  g.addColorStop(0.55, css(mixRgb(mixRgb(bb.bgA, bb.bgB, 0.55), HAZE_COLOR, haze * 0.45)));
  g.addColorStop(1, css(mixRgb(bb.bgB, HAZE_COLOR, haze * 0.45)));
  fillPolygon(ctx, [tl, tr, br, bl], g);
  const sun = projectPoint(cam, [leftToRight ? xEnd - width * 0.22 : xStart + width * 0.22, y1 - height * 0.34, z]);
  if (sun) {
    ctx.save();
    ctx.fillStyle = css(mixRgb(bb.fg, bb.bgB, 0.4), 0.3);
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, (0.42 * cam.focal) / Math.max(0.5, sun.depth), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  drawAffineText(ctx, tl, tr, bl, width, height, bb.title, 0.3, css(mixRgb(bb.fg, HAZE_COLOR, haze * 0.4)), 0.5, 0.4, 800);
  drawAffineText(ctx, tl, tr, bl, width, height, bb.sub, 0.105, css(mixRgb(bb.fg, HAZE_COLOR, haze * 0.55), 0.92), 0.5, 0.64, 600);
  const postColor = css(sunlitColor([58, 62, 70], [0, 0, nz], haze, 0), 0.9);
  for (const frac of [0.22, 0.78]) {
    const px = leftToRight ? xStart + width * frac : xEnd - width * frac;
    drawLine3d(ctx, cam, [px, b.height, z], [px, y0, z], postColor, 0.12);
  }
}

function drawRoofUnits(ctx: Ctx, cam: CameraState, b: Building): void {
  const midZ = (b.zFront + b.zBack) * 0.5;
  for (let i = 0; i < b.roofUnits; i += 1) {
    const r = (k: number): number => hash(b.seed + i * 11.3 + k * 5.1);
    const sx = 1.2 + r(1) * 1.5;
    const sy = 0.6 + r(2) * 1.1;
    const sz = 1.0 + r(3) * 1.4;
    const cx = b.x0 + (b.x1 - b.x0) * (0.24 + i * 0.24 + r(4) * 0.08);
    const cz = midZ + (r(5) - 0.5) * Math.max(1, (b.zBack - b.zFront) * 0.35);
    const col: Rgb = r(6) > 0.5 ? b.palette.accent : [112, 112, 114];
    drawBox3d(ctx, cam, { center: [cx, b.height + sy * 0.5, cz], size: [sx, sy, sz], color: col });
  }
  const r0 = hash(b.seed + 9.3);
  if (r0 > 0.45 && !b.far) {
    const ax = b.x0 + (b.x1 - b.x0) * (0.2 + r0 * 0.55);
    const az = midZ + (hash(b.seed + 2.2) - 0.5) * 2.2;
    const topY = b.height + 2.4 + r0 * 2.2;
    drawLine3d(ctx, cam, [ax, b.height, az], [ax, topY, az], "rgba(48,52,62,0.85)", 0.075);
    drawLine3d(ctx, cam, [ax - 0.32, topY - 0.42, az], [ax + 0.32, topY - 0.42, az], "rgba(48,52,62,0.85)", 0.055);
  }
}

function drawFarFace(ctx: Ctx, cam: CameraState, b: Building, fv: FaceView): void {
  const { face, dist } = fv;
  if (!drawFaceBase(ctx, cam, b, fv)) return;
  const haze = Math.min(0.68, hazeForDistance(dist) + 0.12);
  const width = face.width;
  const margin = 0.5 / width;
  const bays = Math.max(3, b.bays);
  const bayS = (1 - 2 * margin) / bays;
  const stripHaze = haze * 0.85;
  for (let bay = 0; bay < bays; bay += 1) {
    const s0 = margin + bay * bayS + bayS * 0.22;
    const s1 = s0 + bayS * 0.56;
    const glassPts = projectPolygon(cam, quadOnFace(face, s0, s1, b.floorH * 0.6, b.height - 0.9));
    if (glassPts.length < 3) continue;
    const tone = hash(b.seed + bay * 4.7);
    const glassCol = mixRgb(mixRgb(b.palette.glassA, b.palette.glassB, 0.25 + tone * 0.6), HAZE_COLOR, stripHaze);
    fillPolygon(ctx, glassPts, css(sunlitColor(glassCol, face.normal, 0, 0.12), 0.82));
  }
  for (let floor = 0; floor < b.floors; floor += 1) {
    const y = b.floorH * (floor + 0.5);
    const band = projectPolygon(cam, quadOnFace(face, margin * 0.6, 1 - margin * 0.6, y, y + 0.2));
    fillPolygon(ctx, band, css(mixRgb(b.palette.frame, HAZE_COLOR, haze), 0.42));
    for (let bay = 0; bay < bays; bay += 1) {
      const r = hash(b.seed + floor * 9.1 + bay * 3.7);
      if (r > 0.17) continue;
      const s0 = margin + bay * bayS + bayS * 0.27;
      const lit = projectPolygon(cam, quadOnFace(face, s0, s0 + bayS * 0.46, y - b.floorH * 0.26, y - b.floorH * 0.05));
      fillPolygon(ctx, lit, css(mixRgb(b.palette.lit, HAZE_COLOR, haze * 0.45), 0.9));
    }
  }
  if (b.fins) {
    for (let bay = 0; bay <= bays; bay += 1) {
      const s = margin + bay * bayS;
      const strip = projectPolygon(cam, quadOnFace(face, s - 0.075 / width, s + 0.075 / width, 0.4, b.height - 0.6));
      fillPolygon(ctx, strip, css(mixRgb(b.palette.frame, HAZE_COLOR, haze), 0.55));
    }
  }
  const crown = projectPolygon(cam, quadOnFace(face, 0, 1, b.height - 0.55, b.height));
  fillPolygon(ctx, crown, css(sunlitColor(b.palette.trim, face.normal, haze, 0.06)));
  return;
}

function drawBuilding(ctx: Ctx, cam: CameraState, b: Building): void {
  const cx = (b.x0 + b.x1) * 0.5;
  const cy = b.height * 0.5;
  const cz = (b.zFront + b.zBack) * 0.5;
  const radius = Math.hypot(b.x1 - b.x0, b.height, b.zBack - b.zFront) * 0.5;
  const depth = cameraDepth(cam, [cx, cy, cz]);
  if (depth + radius < cam.near) return;
  if (depth - radius > 240) return;
  const faces = visibleFaces(b, cam);
  for (const fv of faces) {
    if (b.far) {
      drawFarFace(ctx, cam, b, fv);
      continue;
    }
    if (!drawFaceBase(ctx, cam, b, fv)) continue;
    if (fv.face.kind === "front") drawFrontFace(ctx, cam, b, fv);
    else drawSideDetails(ctx, cam, b, fv.face, hazeForDistance(fv.dist));
  }
  if (!b.far) {
    drawRoofUnits(ctx, cam, b);
    drawBillboard(ctx, cam, b);
    drawBladeSign(ctx, cam, b);
  }
  return;
}

export function drawBuildings(ctx: Ctx, cam: CameraState): void {
  const sorted = ALL_BUILDINGS.map((b) => ({
    b,
    depth: cameraDepth(cam, [(b.x0 + b.x1) * 0.5, b.height * 0.5, (b.zFront + b.zBack) * 0.5]),
  })).sort((a, b) => b.depth - a.depth);
  for (const item of sorted) drawBuilding(ctx, cam, item.b);
}

export function buildingAtScreenPoint(cam: CameraState, b: Building, x: number, y: number): boolean {
  for (const fv of visibleFaces(b, cam)) {
    const pts = projectPolygon(cam, fv.face.corners);
    if (pointInPolygon(x, y, pts)) return true;
  }
  return false;
}
