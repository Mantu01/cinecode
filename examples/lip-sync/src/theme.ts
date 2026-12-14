export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;
export const DURATION = 74.4;
export const TOTAL_FRAMES = Math.round(DURATION * FPS);

export const PALETTE = {
  bgPaper: "#f6f1e7",
  bgWarm: "#fbf8f1",
  bgDeep: "#ebe2cf",
  cardBg: "#ffffff",
  cardBorder: "#d8ceba",
  codeBg: "#1c1917",
  codeHeader: "#292524",
  codeBorder: "#44403c",
  ink: "#1c1917",
  inkSoft: "#44403c",
  muted: "#78716c",
  faint: "#a8a29e",
  accent: "#c2410c",
  accentSoft: "#ffedd5",
  amber: "#b45309",
  amberSoft: "#fef3c7",
  emerald: "#047857",
  emeraldSoft: "#d1fae5",
  crimson: "#b91c1c",
  crimsonSoft: "#fee2e2",
  skinLight: "#f1c2a0",
  skinMid: "#df9f79",
  skinShadow: "#b57452",
  skinDeep: "#8c5136",
  blush: "#e28574",
  hairBase: "#1e1918",
  hairMid: "#302724",
  hairHighlight: "#54433d",
  shirtBase: "#f5efe6",
  shirtShade: "#dcd3c4",
  jacketBase: "#243038",
  jacketLight: "#34444f",
  jacketShadow: "#161e24",
  jacketLapel: "#1c262d",
  lipUpper: "#a85652",
  lipLower: "#c96e68",
  lipHighlight: "#df9089",
  oralDark: "#381418",
  teeth: "#f4efe7",
  tongue: "#cc6c72",
} as const;

export const FONTS = {
  display: '"Bahnschrift", "Segoe UI", Arial, sans-serif',
  body: '"Segoe UI", Arial, sans-serif',
  mono: '"Consolas", "Cascadia Mono", monospace',
} as const;

export function rgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
