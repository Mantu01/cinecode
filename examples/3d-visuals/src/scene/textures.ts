import { noise2d, random } from "cinecode/random";
import type { ProceduralTexture } from "./types.ts";

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function fbm(seed: number, x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += noise2d(seed + i * 31, x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / (norm || 1);
}

function heightToNormalMap(
  id: string,
  width: number,
  height: number,
  heights: Float32Array,
  strength: number,
): ProceduralTexture {
  const data = new Uint8Array(width * height * 4);
  const sampleH = (x: number, y: number): number => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % height) + height) % height;
    return heights[wy * width + wx]!;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const hL = sampleH(x - 1, y);
      const hR = sampleH(x + 1, y);
      const hD = sampleH(x, y - 1);
      const hU = sampleH(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1;
      const len = Math.hypot(dx, dy, dz) || 1;
      const idx = (y * width + x) * 4;
      data[idx] = clampByte(((dx / len) * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte(((dy / len) * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte(((dz / len) * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  return { id, width, height, data, srgb: false };
}

function createWalnutTextures(size = 256): ProceduralTexture[] {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const rng = random(4041);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const warp = fbm(101, u * 3.0, v * 1.2, 4) * 0.34;
      const ringCoord = (v * 6.5 + warp + Math.sin(u * Math.PI * 2) * 0.12) * Math.PI;
      const rings = 0.5 + 0.5 * Math.sin(ringCoord + fbm(202, u * 6, v * 2.2, 3) * 1.45);
      const fibers = noise2d(303, u * 44, v * 5.5) * 0.5;
      const pores = Math.max(0, noise2d(404, u * 36, v * 14) - 0.62) * 1.1;
      const micro = (rng.next() - 0.5) * 0.015;

      const tone = 0.34 + rings * 0.46 + fibers * 0.12 - pores * 0.2 + micro;
      const clamped = Math.max(0.05, Math.min(1, tone));
      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(30 + clamped * 52);
      albedo[idx + 1] = clampByte(17 + clamped * 29);
      albedo[idx + 2] = clampByte(10 + clamped * 17);
      albedo[idx + 3] = 255;

      const roughVal = Math.max(0.42, Math.min(0.66, 0.46 + (1 - rings) * 0.1 + pores * 0.14));
      const roughByte = clampByte(roughVal * 255);
      roughness[idx] = roughByte;
      roughness[idx + 1] = roughByte;
      roughness[idx + 2] = roughByte;
      roughness[idx + 3] = 255;

      heights[y * size + x] = rings * 0.25 + fibers * 0.18 - pores * 0.25;
    }
  }

  return [
    { id: "walnut_albedo", width: size, height: size, data: albedo, srgb: true },
    { id: "walnut_roughness", width: size, height: size, data: roughness, srgb: false },
    heightToNormalMap("walnut_normal", size, size, heights, 0.34),
  ];
}

function createBrushedAluminumTextures(size = 256): ProceduralTexture[] {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);
  const rng = random(5052);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const rowStreak = noise2d(601, 0.5, v * 72) * 0.45 + (rng.next() - 0.5) * 0.15;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const fine = noise2d(602, u * 10, v * 96) * 0.55 + rowStreak * 0.45;
      const macro = fbm(603, u * 2.5, v * 2.5, 2) * 0.08;
      const val = Math.max(0, Math.min(1, 0.5 + fine * 0.2 + macro));
      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(15 + val * 14);
      albedo[idx + 1] = clampByte(16 + val * 15);
      albedo[idx + 2] = clampByte(20 + val * 18);
      albedo[idx + 3] = 255;

      const roughByte = clampByte((0.3 + (1 - val) * 0.14) * 255);
      roughness[idx] = roughByte;
      roughness[idx + 1] = roughByte;
      roughness[idx + 2] = roughByte;
      roughness[idx + 3] = 255;

      heights[y * size + x] = fine * 0.25;
    }
  }

  return [
    { id: "alu_albedo", width: size, height: size, data: albedo, srgb: true },
    { id: "alu_roughness", width: size, height: size, data: roughness, srgb: false },
    heightToNormalMap("alu_normal", size, size, heights, 0.22),
  ];
}

function createWeaveTextures(size = 128): ProceduralTexture[] {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const fineWeave = (noise2d(702, u * 32, v * 32) + noise2d(703, u * 18, v * 18) * 0.5) * 0.5 + 0.5;
      const mottling = noise2d(701, u * 4, v * 4) * 0.06;
      const shade = 0.08 + fineWeave * 0.04 + mottling;
      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(shade * 145);
      albedo[idx + 1] = clampByte(shade * 152);
      albedo[idx + 2] = clampByte(shade * 172);
      albedo[idx + 3] = 255;

      const rByte = clampByte((0.78 + (1 - fineWeave) * 0.12) * 255);
      roughness[idx] = rByte;
      roughness[idx + 1] = rByte;
      roughness[idx + 2] = rByte;
      roughness[idx + 3] = 255;
      heights[y * size + x] = fineWeave * 0.35;
    }
  }

  return [
    { id: "weave_albedo", width: size, height: size, data: albedo, srgb: true },
    { id: "weave_roughness", width: size, height: size, data: roughness, srgb: false },
    heightToNormalMap("weave_normal", size, size, heights, 0.22),
  ];
}

function createLeatherTextures(size = 128): ProceduralTexture[] {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const cell = Math.abs(noise2d(811, u * 16, v * 16));
      const fine = noise2d(812, u * 28, v * 28) * 0.18;
      const pebble = Math.max(0, 1 - cell * 1.25) * 0.75 + fine;
      const idx = (y * size + x) * 4;
      const base = 14 + pebble * 11;
      albedo[idx] = clampByte(base);
      albedo[idx + 1] = clampByte(base + 1);
      albedo[idx + 2] = clampByte(base + 4);
      albedo[idx + 3] = 255;

      const rByte = clampByte((0.56 + (1 - pebble) * 0.18) * 255);
      roughness[idx] = rByte;
      roughness[idx + 1] = rByte;
      roughness[idx + 2] = rByte;
      roughness[idx + 3] = 255;
      heights[y * size + x] = pebble * 0.45;
    }
  }

  return [
    { id: "leather_albedo", width: size, height: size, data: albedo, srgb: true },
    { id: "leather_roughness", width: size, height: size, data: roughness, srgb: false },
    heightToNormalMap("leather_normal", size, size, heights, 0.28),
  ];
}

function createMonitorScreenTexture(id: string, variant: "left" | "right"): ProceduralTexture {
  const width = 512;
  const height = 288;
  const data = new Uint8Array(width * height * 4);

  const blendPx = (x: number, y: number, r: number, g: number, b: number, a: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = (y * width + x) * 4;
    const inv = 1 - a;
    data[idx] = clampByte(data[idx]! * inv + r * a);
    data[idx + 1] = clampByte(data[idx + 1]! * inv + g * a);
    data[idx + 2] = clampByte(data[idx + 2]! * inv + b * a);
    data[idx + 3] = 255;
  };

  for (let y = 0; y < height; y += 1) {
    const ny = y / height;
    for (let x = 0; x < width; x += 1) {
      const nx = x / width;
      const cx = variant === "left" ? 0.56 : 0.44;
      const cy = 0.46;
      const d = Math.hypot((nx - cx) * 1.4, ny - cy);
      const glowA = Math.exp(-d * d * 5.2);
      const wave = Math.sin(nx * 14 + ny * 6) * 0.5 + 0.5;
      const bgR = 8 + glowA * (variant === "left" ? 105 : 28) + wave * 10;
      const bgG = 11 + glowA * (variant === "left" ? 38 : 112) + wave * 14;
      const bgB = 26 + glowA * (variant === "left" ? 175 : 185) + wave * 24;
      const idx = (y * width + x) * 4;
      data[idx] = clampByte(bgR);
      data[idx + 1] = clampByte(bgG);
      data[idx + 2] = clampByte(bgB);
      data[idx + 3] = 255;
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = x / width;
      const ny = y / height;
      if (variant === "left") {
        if (ny > 0.52) {
          const persp = (ny - 0.52) / 0.48;
          const gx = ((nx - 0.5) / Math.max(0.08, persp + 0.12)) * 2.8;
          const gz = 1 / Math.max(0.05, persp);
          const lineX = Math.abs((gx - Math.floor(gx + 0.5)) * persp);
          const lineZ = Math.abs(gz - Math.floor(gz + 0.5)) * persp;
          if (lineX < 0.025 || lineZ < 0.035) {
            blendPx(x, y, 56, 210, 248, 0.45 * persp);
          }
        }
        const ringDist = Math.abs(Math.hypot((nx - 0.5) * 1.77, ny - 0.42) - 0.22);
        if (ringDist < 0.008) {
          blendPx(x, y, 192, 110, 255, 0.92);
        }
        const innerDist = Math.abs(Math.hypot((nx - 0.5) * 1.77, ny - 0.42) - 0.14);
        if (innerDist < 0.006) {
          blendPx(x, y, 34, 211, 238, 0.88);
        }
      } else {
        const panelL = nx > 0.06 && nx < 0.48 && ny > 0.14 && ny < 0.86;
        const panelR = nx > 0.52 && nx < 0.94 && ny > 0.14 && ny < 0.86;
        if (panelL || panelR) {
          blendPx(x, y, 14, 20, 42, 0.72);
        }
        if (panelL) {
          const row = Math.floor((ny - 0.18) * 32);
          const rowLocal = ((ny - 0.18) * 32) % 1;
          if (row >= 0 && row < 20 && rowLocal > 0.35 && rowLocal < 0.72) {
            const lineLen = 0.12 + ((row * 37) % 19) * 0.014;
            if (nx > 0.09 && nx < 0.09 + lineLen) {
              const col = row % 3 === 0 ? [34, 211, 238] : row % 3 === 1 ? [168, 85, 247] : [96, 165, 250];
              blendPx(x, y, col[0]!, col[1]!, col[2]!, 0.88);
            }
          }
        }
        if (panelR) {
          const waveY = 0.5 + 0.16 * Math.sin(nx * 28) * Math.cos(nx * 11);
          if (Math.abs(ny - waveY) < 0.012) {
            blendPx(x, y, 34, 211, 238, 0.95);
          }
          const waveY2 = 0.52 + 0.12 * Math.cos(nx * 22);
          if (Math.abs(ny - waveY2) < 0.009) {
            blendPx(x, y, 168, 85, 247, 0.85);
          }
        }
      }
    }
  }

  for (let x = 20; x < width - 20; x += 1) {
    blendPx(x, 16, 148, 163, 255, 0.28);
    blendPx(x, height - 16, 56, 189, 248, 0.25);
  }

  return { id, width, height, data, srgb: true };
}

export function createProceduralTextures(): ReadonlyMap<string, ProceduralTexture> {
  const map = new Map<string, ProceduralTexture>();
  const all = [
    ...createWalnutTextures(256),
    ...createBrushedAluminumTextures(256),
    ...createWeaveTextures(128),
    ...createLeatherTextures(128),
    createMonitorScreenTexture("screen_left", "left"),
    createMonitorScreenTexture("screen_right", "right"),
  ];
  for (const tex of all) {
    map.set(tex.id, tex);
  }
  return map;
}
