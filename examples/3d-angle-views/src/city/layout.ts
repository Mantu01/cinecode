import type { Rgb } from "../engine/math.ts";
import { clamp, hash } from "../engine/math.ts";

export interface BuildingPalette {
  readonly base: Rgb;
  readonly trim: Rgb;
  readonly glassA: Rgb;
  readonly glassB: Rgb;
  readonly frame: Rgb;
  readonly accent: Rgb;
  readonly lit: Rgb;
}

export interface ShopSpec {
  readonly name: string;
  readonly signBg: Rgb;
  readonly signFg: Rgb;
  readonly awningA: Rgb;
  readonly awningB: Rgb;
  readonly interior: Rgb;
  readonly interiorAccent: Rgb;
}

export interface BillboardSpec {
  readonly title: string;
  readonly sub: string;
  readonly bgA: Rgb;
  readonly bgB: Rgb;
  readonly fg: Rgb;
}

export interface Building {
  readonly id: number;
  readonly side: number;
  readonly x0: number;
  readonly x1: number;
  readonly zFront: number;
  readonly zBack: number;
  readonly height: number;
  readonly style: string;
  readonly palette: BuildingPalette;
  readonly floors: number;
  readonly bays: number;
  readonly groundH: number;
  readonly floorH: number;
  readonly shop: ShopSpec | null;
  readonly balconies: boolean;
  readonly fins: boolean;
  readonly awning: boolean;
  readonly bladeSign: boolean;
  readonly cornice: boolean;
  readonly billboard: BillboardSpec | null;
  readonly roofUnits: number;
  readonly far: boolean;
  readonly seed: number;
}

const PALETTES: readonly BuildingPalette[] = [
  { base: [203, 166, 128], trim: [234, 208, 178], glassA: [92, 138, 174], glassB: [216, 192, 162], frame: [88, 71, 58], accent: [156, 94, 62], lit: [255, 206, 132] },
  { base: [166, 99, 74], trim: [222, 181, 150], glassA: [74, 112, 146], glassB: [198, 170, 142], frame: [72, 52, 44], accent: [116, 62, 46], lit: [255, 198, 118] },
  { base: [212, 199, 178], trim: [240, 228, 208], glassA: [82, 126, 160], glassB: [190, 185, 177], frame: [84, 82, 84], accent: [94, 110, 126], lit: [255, 212, 146] },
  { base: [102, 112, 124], trim: [170, 180, 190], glassA: [64, 112, 146], glassB: [164, 192, 212], frame: [42, 48, 58], accent: [58, 70, 84], lit: [255, 210, 140] },
  { base: [118, 168, 180], trim: [206, 224, 230], glassA: [58, 118, 154], glassB: [152, 200, 218], frame: [44, 68, 86], accent: [166, 128, 92], lit: [255, 218, 154] },
  { base: [190, 135, 103], trim: [236, 204, 176], glassA: [84, 128, 156], glassB: [226, 190, 158], frame: [92, 66, 52], accent: [142, 82, 58], lit: [255, 202, 128] },
  { base: [150, 153, 149], trim: [214, 210, 200], glassA: [76, 118, 148], glassB: [198, 196, 184], frame: [66, 66, 68], accent: [190, 140, 74], lit: [255, 208, 140] },
  { base: [190, 170, 138], trim: [236, 218, 190], glassA: [70, 110, 136], glassB: [212, 192, 160], frame: [80, 66, 52], accent: [108, 86, 120], lit: [255, 210, 150] },
];

const SHOPS: readonly ShopSpec[] = [
  { name: "Aurora Coffee", signBg: [32, 64, 52], signFg: [247, 234, 206], awningA: [38, 82, 64], awningB: [243, 231, 205], interior: [255, 196, 118], interiorAccent: [122, 76, 44] },
  { name: "Paper & Ink", signBg: [28, 42, 74], signFg: [244, 235, 212], awningA: [34, 52, 92], awningB: [236, 224, 198], interior: [255, 208, 140], interiorAccent: [134, 92, 56] },
  { name: "Mint Bistro", signBg: [238, 228, 206], signFg: [34, 84, 66], awningA: [52, 116, 86], awningB: [242, 233, 214], interior: [255, 190, 116], interiorAccent: [96, 66, 44] },
  { name: "Velvet Threads", signBg: [92, 36, 48], signFg: [244, 224, 196], awningA: [118, 48, 62], awningB: [234, 214, 188], interior: [255, 204, 134], interiorAccent: [120, 72, 48] },
  { name: "Studio Nine", signBg: [38, 40, 46], signFg: [238, 190, 92], awningA: [46, 48, 54], awningB: [222, 186, 104], interior: [255, 214, 150], interiorAccent: [96, 86, 80] },
  { name: "Bloom Florist", signBg: [236, 216, 204], signFg: [74, 98, 62], awningA: [196, 122, 122], awningB: [242, 228, 214], interior: [255, 216, 158], interiorAccent: [110, 136, 84] },
  { name: "Nova Books", signBg: [30, 46, 78], signFg: [240, 200, 120], awningA: [36, 56, 94], awningB: [230, 206, 154], interior: [255, 204, 132], interiorAccent: [118, 80, 52] },
  { name: "Kite Bakery", signBg: [224, 172, 124], signFg: [74, 44, 34], awningA: [184, 96, 68], awningB: [246, 226, 196], interior: [255, 198, 116], interiorAccent: [134, 78, 46] },
  { name: "Sage & Salt", signBg: [116, 134, 112], signFg: [248, 242, 224], awningA: [126, 146, 120], awningB: [240, 234, 214], interior: [255, 208, 142], interiorAccent: [116, 88, 62] },
  { name: "Metro Records", signBg: [30, 30, 34], signFg: [232, 96, 74], awningA: [42, 42, 48], awningB: [210, 86, 70], interior: [255, 196, 130], interiorAccent: [102, 82, 76] },
  { name: "Atlas Athletic", signBg: [36, 72, 132], signFg: [246, 240, 226], awningA: [44, 84, 150], awningB: [236, 230, 216], interior: [255, 212, 150], interiorAccent: [86, 92, 104] },
  { name: "Terra Kitchen", signBg: [152, 86, 58], signFg: [250, 232, 204], awningA: [166, 96, 66], awningB: [242, 224, 198], interior: [255, 194, 114], interiorAccent: [110, 68, 44] },
  { name: "Lumen Optics", signBg: [240, 236, 226], signFg: [36, 54, 86], awningA: [54, 72, 104], awningB: [234, 228, 214], interior: [255, 216, 152], interiorAccent: [100, 106, 118] },
  { name: "Harbor Deli", signBg: [34, 82, 88], signFg: [246, 234, 208], awningA: [42, 100, 104], awningB: [236, 224, 198], interior: [255, 206, 136], interiorAccent: [122, 86, 56] },
  { name: "Cedar Pharmacy", signBg: [40, 92, 66], signFg: [244, 238, 218], awningA: [50, 108, 78], awningB: [236, 230, 212], interior: [255, 220, 162], interiorAccent: [104, 116, 94] },
  { name: "Sunday Market", signBg: [226, 206, 176], signFg: [102, 62, 42], awningA: [206, 132, 86], awningB: [244, 228, 202], interior: [255, 204, 130], interiorAccent: [130, 88, 56] },
];

const BILLBOARDS: readonly BillboardSpec[] = [
  { title: "AURELIA", sub: "EVENING EDIT", bgA: [22, 42, 74], bgB: [214, 132, 86], fg: [250, 238, 214] },
  { title: "NOVA", sub: "MOVE FORWARD", bgA: [30, 74, 82], bgB: [236, 186, 112], fg: [248, 242, 226] },
  { title: "KINETIC", sub: "CITY SERIES", bgA: [84, 36, 62], bgB: [228, 128, 108], fg: [250, 236, 212] },
  { title: "ORBIT", sub: "SOUND & LIGHT", bgA: [26, 34, 54], bgB: [104, 152, 182], fg: [242, 234, 216] },
  { title: "HORIZON", sub: "NEW SEASON", bgA: [146, 72, 48], bgB: [242, 190, 122], fg: [250, 238, 216] },
];

function pickShop(index: number, seed: number): ShopSpec {
  return SHOPS[Math.floor(hash(seed * 3.17 + index * 9.41) * SHOPS.length) % SHOPS.length]!;
}

function makeRow(side: number, fromX: number, toX: number, startId: number, seedBase: number): Building[] {
  const out: Building[] = [];
  let x = fromX;
  let index = 0;
  while (x < toX) {
    const r = (k: number): number => hash(seedBase + index * 13.7 + k * 29.3);
    const width = 7.4 + r(1) * 4.2;
    const x0 = x;
    const x1 = Math.min(toX, x + width);
    const setback = r(2) * 0.55;
    const zFront = side < 0 ? -7.5 - setback : 15.6 + setback;
    const depth = 9.5 + r(3) * 4.5;
    const zBack = side < 0 ? zFront - depth : zFront + depth;
    const styleRoll = r(4);
    const styleIndex =
      styleRoll < 0.14 ? 4 : styleRoll < 0.34 ? 3 : styleRoll < 0.48 ? 7 : styleRoll < 0.64 ? 1 : styleRoll < 0.82 ? 0 : 6;
    const palette = PALETTES[styleIndex]!;
    const tall = styleIndex === 4;
    const height = tall ? 32 + r(5) * 14 : 13 + r(5) * 18;
    const groundH = 4.35;
    const floorH = tall ? 3.35 : 3.1;
    const floors = Math.max(2, Math.floor((height - groundH) / floorH));
    const bays = Math.max(3, Math.round((x1 - x0) / (tall ? 1.55 : 1.95)));
    const shopIndex = startId + index;
    const shop = styleIndex === 4 && r(6) > 0.55 ? null : pickShop(shopIndex, seedBase);
    const billboard = r(7) > 0.78 && height < 34 ? BILLBOARDS[Math.floor(r(8) * BILLBOARDS.length) % BILLBOARDS.length]! : null;
    out.push({
      id: startId + index,
      side,
      x0,
      x1,
      zFront,
      zBack,
      height,
      style: styleIndex === 4 ? "glass" : styleIndex === 3 ? "modern" : styleIndex === 7 ? "deco" : styleIndex === 1 ? "brick" : "stone",
      palette,
      floors,
      bays,
      groundH,
      floorH,
      shop,
      balconies: !tall && r(9) > 0.58,
      fins: tall || r(10) > 0.66,
      awning: shop !== null && r(11) > 0.2,
      bladeSign: shop !== null && r(12) > 0.62,
      cornice: !tall && r(13) > 0.4,
      billboard,
      roofUnits: 1 + Math.floor(r(14) * 3),
      far: false,
      seed: seedBase + index * 101.3,
    });
    x = x1 + (r(15) > 0.84 ? 0.45 : 0.02);
    index += 1;
  }
  return out;
}

function makeFarTowers(): Building[] {
  const towers: Building[] = [];
  const seeds = [
    [-58, -46, 22], [-34, 36, 18], [-12, 48, 24], [10, 40, 20], [32, 52, 22], [56, 44, 18], [78, 58, 22],
    [-64, 40, 20], [-42, 48, 22], [-20, 56, 20], [2, 46, 24], [24, 62, 20], [46, 50, 22], [70, 66, 20], [92, 54, 24],
    [102, 28, 20], [114, -8, 24], [108, 22, 18], [126, 12, 22], [120, -24, 20], [138, 32, 20], [98, 46, 18],
    [-84, 26, 22], [-98, -6, 24], [-92, 20, 18], [-110, 10, 22], [-104, -22, 20], [-122, 28, 20], [-80, 44, 18],
    [-58, -30, 22], [-30, -42, 26], [4, -36, 20], [38, -44, 24], [66, -34, 20], [88, -42, 22],
  ];
  const towerStyles = [3, 4, 6, 2, 7, 4, 0];
  for (let i = 0; i < seeds.length; i += 1) {
    const [cx, cz, baseW] = seeds[i]!;
    const r = (k: number): number => hash(i * 31.7 + k * 17.3 + 5.1);
    const x = cx!;
    const z = cz!;
    const width = baseW! + r(1) * 6;
    const depth = 9 + r(2) * 7;
    const height = 27 + r(3) * 46;
    const styleIndex = towerStyles[i % towerStyles.length]!;
    const palette = PALETTES[styleIndex]!;
    const floorH = 3.5;
    const floors = Math.max(5, Math.floor(height / floorH));
    towers.push({
      id: 1000 + i,
      side: z < 0 ? -1 : 1,
      x0: x - width * 0.5,
      x1: x + width * 0.5,
      zFront: z - depth * 0.5,
      zBack: z + depth * 0.5,
      height,
      style: styleIndex === 4 ? "glass" : styleIndex === 3 ? "modern" : "tower",
      palette,
      floors,
      bays: Math.max(3, Math.round(width / 2.1)),
      groundH: 0,
      floorH,
      shop: null,
      balconies: false,
      fins: styleIndex === 4 || r(4) > 0.5,
      awning: false,
      bladeSign: false,
      cornice: false,
      billboard: null,
      roofUnits: 1 + Math.floor(r(5) * 2),
      far: true,
      seed: 900 + i * 37.1,
    });
  }
  return towers;
}

export const LEFT_BUILDINGS: readonly Building[] = makeRow(-1, -66, 84, 0, 4127.3);
export const RIGHT_BUILDINGS: readonly Building[] = makeRow(1, -70, 88, 200, 7331.9);
export const FAR_TOWERS: readonly Building[] = makeFarTowers();
export const ALL_BUILDINGS: readonly Building[] = [...LEFT_BUILDINGS, ...RIGHT_BUILDINGS, ...FAR_TOWERS];

export const PAVING_COLOR: Rgb = [174, 164, 152];
export const ROAD_COLOR: Rgb = [58, 61, 68];
export const CURB_COLOR: Rgb = [196, 188, 176];
export const TACTILE_COLOR: Rgb = [202, 154, 52];

export function buildingWidth(b: Building): number {
  return b.x1 - b.x0;
}

export function buildingCenter(b: Building): readonly [number, number, number] {
  return [(b.x0 + b.x1) * 0.5, b.height * 0.5, (b.zFront + b.zBack) * 0.5];
}

export function clampStyleIndex(v: number): number {
  return clamp(Math.floor(v), 0, PALETTES.length - 1);
}
