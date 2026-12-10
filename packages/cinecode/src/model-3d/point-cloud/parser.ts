import type { PointCloudData } from "./types.js";
import { computePointCloudBounds, parsePcdPointCloud } from "./pcd-parser.js";

export { parsePcdPointCloud };

export interface CsvParseOptions {
  delimiter?: string;
  hasHeader?: boolean;
}

export function parseXyzPointCloud(data: string): PointCloudData {
  const lines = data.split(/\r?\n/);
  const posArr: number[] = [];
  const colArr: number[] = [];
  const intArr: number[] = [];
  let hasColors = false;
  let hasIntensities = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 3) continue;

    const x = Number.parseFloat(parts[0] ?? "0");
    const y = Number.parseFloat(parts[1] ?? "0");
    const z = Number.parseFloat(parts[2] ?? "0");
    if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) continue;
    posArr.push(x, y, z);

    if (parts.length >= 6) {
      let r = Number.parseFloat(parts[3] ?? "0");
      let g = Number.parseFloat(parts[4] ?? "0");
      let b = Number.parseFloat(parts[5] ?? "0");
      if (r > 1 || g > 1 || b > 1) {
        r /= 255;
        g /= 255;
        b /= 255;
      }
      colArr.push(r, g, b);
      hasColors = true;
      if (parts.length >= 7) {
        const val = Number.parseFloat(parts[6] ?? "0");
        intArr.push(Number.isNaN(val) ? 0 : val);
        hasIntensities = true;
      }
    } else if (parts.length === 4) {
      const val = Number.parseFloat(parts[3] ?? "0");
      intArr.push(Number.isNaN(val) ? 0 : val);
      hasIntensities = true;
    }
  }

  const positions = new Float32Array(posArr);
  return {
    positions,
    colors: hasColors ? new Float32Array(colArr) : undefined,
    intensities: hasIntensities ? new Float32Array(intArr) : undefined,
    count: positions.length / 3,
    bounds: computePointCloudBounds(positions),
  };
}

export function parseCsvPointCloud(data: string, options?: CsvParseOptions): PointCloudData {
  const lines = data.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0 || !lines[0]) {
    const pos = new Float32Array(0);
    return { positions: pos, count: 0, bounds: { min: [0, 0, 0], max: [0, 0, 0] } };
  }

  const firstLine = lines[0];
  const delim = options?.delimiter ?? (firstLine.includes(",") ? "," : firstLine.includes(";") ? ";" : "\t");
  let startIdx = 0;
  const headerMap: Record<string, number> = {};
  const firstParts = firstLine.split(delim).map((s) => s.trim().toLowerCase());
  const isHeader = options?.hasHeader ?? firstParts.some((p) => p === "x" || p === "y" || p === "z" || Number.isNaN(Number(p)));

  if (isHeader) {
    firstParts.forEach((name, idx) => {
      headerMap[name] = idx;
    });
    startIdx = 1;
  } else {
    headerMap.x = 0;
    headerMap.y = 1;
    headerMap.z = 2;
    headerMap.r = 3;
    headerMap.g = 4;
    headerMap.b = 5;
    headerMap.intensity = 6;
  }

  const xi = headerMap.x ?? 0;
  const yi = headerMap.y ?? 1;
  const zi = headerMap.z ?? 2;
  const ri = headerMap.r ?? headerMap.red;
  const gi = headerMap.g ?? headerMap.green;
  const bi = headerMap.b ?? headerMap.blue;
  const ii = headerMap.intensity ?? headerMap.scalar ?? headerMap.val;
  const ci = headerMap.classification ?? headerMap.class ?? headerMap.label;

  const posArr: number[] = [];
  const colArr: number[] = [];
  const intArr: number[] = [];
  const clsArr: number[] = [];
  const hasColors = ri !== undefined && gi !== undefined && bi !== undefined;
  const hasIntensities = ii !== undefined;
  const hasClass = ci !== undefined;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const parts = line.split(delim);
    if (parts.length <= Math.max(xi, yi, zi)) continue;
    const x = Number.parseFloat(parts[xi] ?? "0");
    const y = Number.parseFloat(parts[yi] ?? "0");
    const z = Number.parseFloat(parts[zi] ?? "0");
    if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) continue;
    posArr.push(x, y, z);

    if (hasColors && parts.length > Math.max(ri ?? 0, gi ?? 0, bi ?? 0)) {
      let r = Number.parseFloat(parts[ri!] ?? "0");
      let g = Number.parseFloat(parts[gi!] ?? "0");
      let b = Number.parseFloat(parts[bi!] ?? "0");
      if (r > 1 || g > 1 || b > 1) {
        r /= 255;
        g /= 255;
        b /= 255;
      }
      colArr.push(r, g, b);
    }

    if (hasIntensities && parts.length > (ii ?? 0)) {
      const v = Number.parseFloat(parts[ii!] ?? "0");
      intArr.push(Number.isNaN(v) ? 0 : v);
    }

    if (hasClass && parts.length > (ci ?? 0)) {
      const c = Number.parseInt(parts[ci!] ?? "0", 10);
      clsArr.push(Number.isNaN(c) ? 0 : c);
    }
  }

  const positions = new Float32Array(posArr);
  return {
    positions,
    colors: hasColors ? new Float32Array(colArr) : undefined,
    intensities: hasIntensities ? new Float32Array(intArr) : undefined,
    classifications: hasClass ? new Uint16Array(clsArr) : undefined,
    count: positions.length / 3,
    bounds: computePointCloudBounds(positions),
  };
}

export function parseJsonPointCloud(data: string | unknown): PointCloudData {
  const json = typeof data === "string" ? JSON.parse(data) : data;
  const items: unknown[] = Array.isArray(json)
    ? json
    : Array.isArray((json as Record<string, unknown>).points)
    ? ((json as Record<string, unknown>).points as unknown[])
    : [];

  const posArr: number[] = [];
  const colArr: number[] = [];
  const intArr: number[] = [];
  const clsArr: number[] = [];
  let hasColors = false;
  let hasIntensities = false;
  let hasClass = false;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (Array.isArray(item)) {
      if (item.length < 3) continue;
      posArr.push(Number(item[0]), Number(item[1]), Number(item[2]));
      if (item.length >= 6) {
        let r = Number(item[3]);
        let g = Number(item[4]);
        let b = Number(item[5]);
        if (r > 1 || g > 1 || b > 1) {
          r /= 255;
          g /= 255;
          b /= 255;
        }
        colArr.push(r, g, b);
        hasColors = true;
        if (item.length >= 7) {
          intArr.push(Number(item[6]));
          hasIntensities = true;
        }
      } else if (item.length === 4) {
        intArr.push(Number(item[3]));
        hasIntensities = true;
      }
    } else if (item && typeof item === "object") {
      const p = item as Record<string, number>;
      const x = p.x ?? p.X ?? 0;
      const y = p.y ?? p.Y ?? 0;
      const z = p.z ?? p.Z ?? 0;
      posArr.push(x, y, z);

      if ("r" in p || "red" in p) {
        let r = p.r ?? p.red ?? 0;
        let g = p.g ?? p.green ?? 0;
        let b = p.b ?? p.blue ?? 0;
        if (r > 1 || g > 1 || b > 1) {
          r /= 255;
          g /= 255;
          b /= 255;
        }
        colArr.push(r, g, b);
        hasColors = true;
      }
      if ("intensity" in p || "scalar" in p || "value" in p) {
        intArr.push(p.intensity ?? p.scalar ?? p.value ?? 0);
        hasIntensities = true;
      }
      if ("classification" in p || "class" in p || "label" in p) {
        clsArr.push(p.classification ?? p.class ?? p.label ?? 0);
        hasClass = true;
      }
    }
  }

  const positions = new Float32Array(posArr);
  return {
    positions,
    colors: hasColors ? new Float32Array(colArr) : undefined,
    intensities: hasIntensities ? new Float32Array(intArr) : undefined,
    classifications: hasClass ? new Uint16Array(clsArr) : undefined,
    count: positions.length / 3,
    bounds: computePointCloudBounds(positions),
  };
}

export function parsePointCloud(
  data: string | ArrayBuffer | Uint8Array,
  format?: "csv" | "json" | "xyz" | "pcd",
): PointCloudData {
  if (format === "pcd") return parsePcdPointCloud(data);
  if (format === "csv") return parseCsvPointCloud(typeof data === "string" ? data : new TextDecoder().decode(data));
  if (format === "xyz") return parseXyzPointCloud(typeof data === "string" ? data : new TextDecoder().decode(data));
  if (format === "json") return parseJsonPointCloud(data);

  if (typeof data !== "string") {
    const head = new TextDecoder().decode(new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer, 0, 100));
    if (head.includes("# .PCD") || head.includes("VERSION .7") || head.includes("VERSION 0.7")) {
      return parsePcdPointCloud(data);
    }
    const text = new TextDecoder().decode(data);
    return parsePointCloud(text);
  }

  const trimmed = data.trim();
  if (trimmed.startsWith("# .PCD") || trimmed.includes("FIELDS ") || trimmed.includes("DATA ")) {
    return parsePcdPointCloud(data);
  }
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    return parseJsonPointCloud(data);
  }
  if (trimmed.includes(",") || trimmed.includes(";")) {
    return parseCsvPointCloud(data);
  }
  return parseXyzPointCloud(data);
}
