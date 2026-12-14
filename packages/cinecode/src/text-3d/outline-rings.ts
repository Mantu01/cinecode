export type ChamferProfile = "linear" | "round" | "convex" | "concave";

export interface ContourPoint {
  readonly x: number;
  readonly y: number;
}

export interface GlyphRing {
  readonly points: ContourPoint[];
  readonly isHole: boolean;
}

export interface OutlineCommand {
  readonly type: string;
  readonly x?: number;
  readonly y?: number;
  readonly x1?: number;
  readonly y1?: number;
  readonly x2?: number;
  readonly y2?: number;
}

function sampleQuadraticBezier(p0: ContourPoint, p1: ContourPoint, p2: ContourPoint, steps = 4): ContourPoint[] {
  const result: ContourPoint[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    result.push({
      x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
      y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
    });
  }
  return result;
}

function sampleCubicBezier(
  p0: ContourPoint,
  p1: ContourPoint,
  p2: ContourPoint,
  p3: ContourPoint,
  steps = 5,
): ContourPoint[] {
  const result: ContourPoint[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    result.push({
      x: inv * inv * inv * p0.x + 3 * inv * inv * t * p1.x + 3 * inv * t * t * p2.x + t * t * t * p3.x,
      y: inv * inv * inv * p0.y + 3 * inv * inv * t * p1.y + 3 * inv * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return result;
}

function isClockwise(points: readonly ContourPoint[]): boolean {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const cur = points[i]!;
    const next = points[(i + 1) % points.length]!;
    sum += (next.x - cur.x) * (next.y + cur.y);
  }
  return sum > 0;
}

export function pathCommandsToRings(commands: readonly OutlineCommand[]): GlyphRing[] {
  const rings: GlyphRing[] = [];
  let currentRing: ContourPoint[] = [];
  let currentPoint: ContourPoint = { x: 0, y: 0 };

  for (const cmd of commands) {
    if (cmd.type === "M") {
      if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
      currentPoint = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing = [currentPoint];
    } else if (cmd.type === "L") {
      currentPoint = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing.push(currentPoint);
    } else if (cmd.type === "Q") {
      const nextPt = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing.push(...sampleQuadraticBezier(currentPoint, { x: cmd.x1 ?? 0, y: cmd.y1 ?? 0 }, nextPt));
      currentPoint = nextPt;
    } else if (cmd.type === "C") {
      const nextPt = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing.push(
        ...sampleCubicBezier(currentPoint, { x: cmd.x1 ?? 0, y: cmd.y1 ?? 0 }, { x: cmd.x2 ?? 0, y: cmd.y2 ?? 0 }, nextPt),
      );
      currentPoint = nextPt;
    } else if (cmd.type === "Z") {
      if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
      currentRing = [];
    }
  }

  if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
  return rings;
}

export function hbJsonToRings(
  commands: readonly { type: string; values: readonly number[] }[],
  offsetX: number,
  offsetY: number,
  scale: number,
): GlyphRing[] {
  const mapped: OutlineCommand[] = commands.map((cmd) => {
    const v = cmd.values;
    if (cmd.type === "M" || cmd.type === "L") {
      return { type: cmd.type, x: offsetX + (v[0] ?? 0) * scale, y: offsetY + (v[1] ?? 0) * scale };
    }
    if (cmd.type === "Q") {
      return {
        type: "Q",
        x1: offsetX + (v[0] ?? 0) * scale,
        y1: offsetY + (v[1] ?? 0) * scale,
        x: offsetX + (v[2] ?? 0) * scale,
        y: offsetY + (v[3] ?? 0) * scale,
      };
    }
    if (cmd.type === "C") {
      return {
        type: "C",
        x1: offsetX + (v[0] ?? 0) * scale,
        y1: offsetY + (v[1] ?? 0) * scale,
        x2: offsetX + (v[2] ?? 0) * scale,
        y2: offsetY + (v[3] ?? 0) * scale,
        x: offsetX + (v[4] ?? 0) * scale,
        y: offsetY + (v[5] ?? 0) * scale,
      };
    }
    return { type: cmd.type };
  });
  return pathCommandsToRings(mapped);
}

export function chamferProfileOffset(t: number, profile: ChamferProfile): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (profile) {
    case "linear":
      return clamped;
    case "round":
      return Math.sin(clamped * (Math.PI / 2));
    case "convex":
      return Math.sqrt(1 - (1 - clamped) * (1 - clamped));
    case "concave":
      return 1 - Math.cos(clamped * (Math.PI / 2));
    default:
      return clamped;
  }
}
