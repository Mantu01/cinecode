export type HeightmapSampler = (u: number, v: number, time?: number) => number;

export interface WaveOctave {
  amplitude: number;
  wavelength: number;
  speed: number;
  direction: [number, number];
  steepness?: number;
}

export function createImageHeightmapSampler(
  image: { width: number; height: number; data: Uint8ClampedArray | Uint8Array },
): HeightmapSampler {
  const { width, height, data } = image;
  return (u: number, v: number): number => {
    const cu = Math.max(0, Math.min(1, u));
    const cv = Math.max(0, Math.min(1, v));
    const px = Math.min(width - 1, Math.floor(cu * (width - 1)));
    const py = Math.min(height - 1, Math.floor(cv * (height - 1)));
    const offset = (py * width + px) * 4;
    const r = data[offset] ?? 0;
    const g = data[offset + 1] ?? 0;
    const b = data[offset + 2] ?? 0;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  };
}

export function createWaterWaveSampler(octaves: WaveOctave[]): HeightmapSampler {
  return (u: number, v: number, time = 0): number => {
    let elevation = 0;
    for (let i = 0; i < octaves.length; i++) {
      const oct = octaves[i]!;
      const dirLen = Math.hypot(oct.direction[0], oct.direction[1]) || 1;
      const dx = oct.direction[0] / dirLen;
      const dy = oct.direction[1] / dirLen;
      const k = (2 * Math.PI) / oct.wavelength;
      const phase = k * (u * dx + v * dy) + oct.speed * time;
      elevation += oct.amplitude * Math.sin(phase);
    }
    return elevation;
  };
}

export function createPerlinHeightmapSampler(options: {
  scale?: number;
  octaves?: number;
  persistence?: number;
  lacunarity?: number;
} = {}): HeightmapSampler {
  const scale = options.scale ?? 4.0;
  const numOctaves = options.octaves ?? 4;
  const persistence = options.persistence ?? 0.5;
  const lacunarity = options.lacunarity ?? 2.0;

  function hash(x: number, y: number): number {
    const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return s - Math.floor(s);
  }

  function noise2D(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;

    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);

    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);

    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  return (u: number, v: number, time = 0): number => {
    let total = 0;
    let frequency = scale;
    let amplitude = 1.0;
    let maxAmp = 0;

    for (let o = 0; o < numOctaves; o++) {
      total += noise2D(u * frequency + time * 0.1, v * frequency + time * 0.1) * amplitude;
      maxAmp += amplitude;
      amplitude *= persistence;
      frequency *= lacunarity;
    }

    return total / maxAmp;
  };
}
