import type { PointCloudData } from "./types.js";

export function computePointCloudBounds(
  positions: Float32Array,
): { min: [number, number, number]; max: [number, number, number] } {
  if (positions.length === 0) {
    return { min: [0, 0, 0], max: [0, 0, 0] };
  }
  let minX = positions[0] ?? 0;
  let minY = positions[1] ?? 0;
  let minZ = positions[2] ?? 0;
  let maxX = positions[0] ?? 0;
  let maxY = positions[1] ?? 0;
  let maxZ = positions[2] ?? 0;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

export function parsePcdPointCloud(data: string | ArrayBuffer | Uint8Array): PointCloudData {
  let headerText: string;
  let binaryOffset = -1;
  let buffer: Uint8Array;

  if (typeof data === "string") {
    const match = data.match(/^DATA\s+(\w+)/m);
    if (!match || match.index === undefined) throw new Error("Invalid PCD file: missing DATA header");
    headerText = data.substring(0, match.index + match[0].length);
    buffer = new TextEncoder().encode(data);
  } else {
    buffer = data instanceof Uint8Array ? data : new Uint8Array(data);
    const textChunk = new TextDecoder("utf-8").decode(buffer.subarray(0, Math.min(buffer.length, 4096)));
    const match = textChunk.match(/^DATA\s+(\w+)\r?\n/m);
    if (!match || match.index === undefined) throw new Error("Invalid PCD header");
    headerText = textChunk.substring(0, match.index + match[0].length);
    binaryOffset = match.index + match[0].length;
  }

  const lines = headerText.split(/\r?\n/);
  const header: Record<string, string[]> = {};
  let dataMode = "ascii";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split(/\s+/);
    const key = (parts[0] ?? "").toUpperCase();
    header[key] = parts.slice(1);
    if (key === "DATA") {
      dataMode = (parts[1] ?? "ascii").toLowerCase();
    }
  }

  const fields = header.FIELDS || ["x", "y", "z"];
  const sizes = (header.SIZE || []).map((s) => Number.parseInt(s, 10));
  const types = header.TYPE || [];
  const points = Number.parseInt((header.POINTS?.[0] || "0"), 10);

  const xi = fields.indexOf("x");
  const yi = fields.indexOf("y");
  const zi = fields.indexOf("z");
  const rgbi = fields.indexOf("rgb");
  const inti = fields.indexOf("intensity");

  const posArr = new Float32Array(points * 3);
  const colArr = rgbi !== -1 ? new Float32Array(points * 3) : undefined;
  const intArr = inti !== -1 ? new Float32Array(points) : undefined;

  if (dataMode === "ascii") {
    const fullText = typeof data === "string" ? data : new TextDecoder("utf-8").decode(buffer);
    const lastLine = lines[lines.length - 1] ?? "";
    const dataStart = fullText.indexOf(lastLine) + lastLine.length;
    const bodyLines = fullText.substring(dataStart).trim().split(/\r?\n/);

    let written = 0;
    for (let i = 0; i < bodyLines.length && written < points; i++) {
      const bLine = bodyLines[i];
      if (!bLine) continue;
      const parts = bLine.trim().split(/\s+/);
      if (parts.length < fields.length) continue;

      const x = Number.parseFloat(parts[xi] ?? "0");
      const y = Number.parseFloat(parts[yi] ?? "0");
      const z = Number.parseFloat(parts[zi] ?? "0");
      posArr[written * 3] = x;
      posArr[written * 3 + 1] = y;
      posArr[written * 3 + 2] = z;

      if (rgbi !== -1 && colArr) {
        const rgbVal = Number.parseInt(parts[rgbi] ?? "0", 10);
        colArr[written * 3] = ((rgbVal >> 16) & 0xff) / 255;
        colArr[written * 3 + 1] = ((rgbVal >> 8) & 0xff) / 255;
        colArr[written * 3 + 2] = (rgbVal & 0xff) / 255;
      }
      if (inti !== -1 && intArr) {
        intArr[written] = Number.parseFloat(parts[inti] ?? "0");
      }
      written++;
    }
  } else if (dataMode === "binary") {
    let stride = 0;
    for (let i = 0; i < sizes.length; i++) {
      stride += sizes[i] ?? 0;
    }
    const view = new DataView(buffer.buffer, buffer.byteOffset + binaryOffset);

    for (let i = 0; i < points; i++) {
      const base = i * stride;
      let offset = 0;
      for (let f = 0; f < fields.length; f++) {
        const size = sizes[f] ?? 4;
        const type = types[f] ?? "F";
        let val = 0;
        if (type === "F") {
          val = size === 8 ? view.getFloat64(base + offset, true) : view.getFloat32(base + offset, true);
        } else if (type === "U") {
          val = size === 1 ? view.getUint8(base + offset) : size === 2 ? view.getUint16(base + offset, true) : view.getUint32(base + offset, true);
        } else if (type === "I") {
          val = size === 1 ? view.getInt8(base + offset) : size === 2 ? view.getInt16(base + offset, true) : view.getInt32(base + offset, true);
        }

        if (f === xi) posArr[i * 3] = val;
        else if (f === yi) posArr[i * 3 + 1] = val;
        else if (f === zi) posArr[i * 3 + 2] = val;
        else if (f === rgbi && colArr) {
          const uintVal = view.getUint32(base + offset, true);
          colArr[i * 3] = ((uintVal >> 16) & 0xff) / 255;
          colArr[i * 3 + 1] = ((uintVal >> 8) & 0xff) / 255;
          colArr[i * 3 + 2] = (uintVal & 0xff) / 255;
        } else if (f === inti && intArr) {
          intArr[i] = val;
        }

        offset += size;
      }
    }
  }

  return {
    positions: posArr,
    colors: colArr,
    intensities: intArr,
    count: points,
    bounds: computePointCloudBounds(posArr),
  };
}
