export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface ChromaOptions {
  keyColor: RGB;
  /** 0..100 sensitivity threshold for background removal */
  tolerance: number;
  /** 0..60 soft edge feathering range */
  smoothness: number;
  /** 0..100 color spill removal strength along foreground edges */
  despill: number;
  /** 0..3 edge contraction pixels to trim residual fringe */
  edgeChoke: number;
  /** If true, only remove background pixels connected to image borders */
  contiguousOnly: boolean;
}

export const DEFAULT_CHROMA_OPTIONS: ChromaOptions = {
  keyColor: { r: 0, g: 255, b: 0 },
  tolerance: 40,
  smoothness: 16,
  despill: 85,
  edgeChoke: 1,
  contiguousOnly: false,
};

export function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function rgbToHex({ r, g, b }: RGB): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16) || 0,
      g: parseInt(clean[1] + clean[1], 16) || 0,
      b: parseInt(clean[2] + clean[2], 16) || 0,
    };
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) {
    return { r: 0, g: 255, b: 0 };
  }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToYCbCr(r: number, g: number, b: number): { y: number; cb: number; cr: number } {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return { y, cb, cr };
}

export function detectScreenType(rgb: RGB): 'green' | 'blue' | 'other' {
  const maxC = Math.max(rgb.r, rgb.g, rgb.b);
  const minC = Math.min(rgb.r, rgb.g, rgb.b);
  const saturation = maxC === 0 ? 0 : (maxC - minC) / maxC;
  if (saturation < 0.35 || maxC < 80) {
    return 'other';
  }
  if (rgb.g > rgb.r + 45 && rgb.g > rgb.b + 45) {
    return 'green';
  }
  if (rgb.b > rgb.r + 45 && rgb.b > rgb.g + 35) {
    return 'blue';
  }
  return 'other';
}

/**
 * Samples border & corner pixels to find the median dominant background color.
 */
export function detectKeyColor(data: Uint8ClampedArray, width: number, height: number): RGB {
  if (width <= 0 || height <= 0 || data.length < 4) {
    return { r: 0, g: 255, b: 0 };
  }

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const pushPixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] < 20) return;
    rs.push(data[idx]);
    gs.push(data[idx + 1]);
    bs.push(data[idx + 2]);
  };

  const stepX = Math.max(1, Math.floor(width / 32));
  const stepY = Math.max(1, Math.floor(height / 32));

  // Top & bottom borders
  for (let x = 0; x < width; x += stepX) {
    pushPixel(x, 0);
    pushPixel(x, height - 1);
  }
  // Left & right borders
  for (let y = 0; y < height; y += stepY) {
    pushPixel(0, y);
    pushPixel(width - 1, y);
  }

  if (rs.length === 0) {
    return { r: 0, g: 255, b: 0 };
  }

  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);

  const mid = Math.floor(rs.length / 2);
  return { r: rs[mid], g: gs[mid], b: bs[mid] };
}

/**
 * Computes raw pixel distance to the key color in perceptual chroma+luma space.
 * Protects natural darker greens (like plant foliage) when keying bright neon green.
 */
export function computeKeyDistance(
  r: number,
  g: number,
  b: number,
  keyColor: RGB,
  keyYCbCr: { y: number; cb: number; cr: number },
  screenType: 'green' | 'blue' | 'other',
): number {
  if (screenType === 'green' || screenType === 'blue') {
    const { y, cb, cr } = rgbToYCbCr(r, g, b);
    const chromaDist = Math.hypot(cb - keyYCbCr.cb, cr - keyYCbCr.cr);
    const lumaDist = Math.abs(y - keyYCbCr.y);
    return chromaDist + lumaDist * 0.35;
  }
  return Math.hypot(r - keyColor.r, g - keyColor.g, b - keyColor.b) * 0.65;
}

/**
 * Applies chroma-key transparency, optional edge-connected flood filter,
 * morphological edge choke, edge-localized spill suppression, and manual brush mask overrides.
 */
export function applyChromaKey(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  options: ChromaOptions,
  manualMask?: Int8Array | null,
): Uint8ClampedArray {
  const pixelCount = width * height;
  const output = new Uint8ClampedArray(source.length);
  output.set(source);

  const screenType = detectScreenType(options.keyColor);
  const keyYCbCr = rgbToYCbCr(options.keyColor.r, options.keyColor.g, options.keyColor.b);

  const tol = Math.max(1, options.tolerance * 1.45);
  const feather = Math.max(0.001, options.smoothness * 1.25);

  const alphaMap = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    const origA = source[p + 3];
    if (origA === 0) {
      alphaMap[i] = 0;
      continue;
    }

    const dist = computeKeyDistance(
      source[p],
      source[p + 1],
      source[p + 2],
      options.keyColor,
      keyYCbCr,
      screenType,
    );

    if (dist <= tol) {
      alphaMap[i] = 0;
    } else if (dist < tol + feather) {
      const ratio = (dist - tol) / feather;
      alphaMap[i] = clampByte(ratio * origA);
    } else {
      alphaMap[i] = origA;
    }
  }

  // If contiguousOnly is enabled, keep only transparent regions reachable from borders
  if (options.contiguousOnly && width > 0 && height > 0) {
    const reachable = new Uint8Array(pixelCount);
    const queue = new Int32Array(pixelCount);
    let head = 0;
    let tail = 0;

    const tryEnqueue = (idx: number) => {
      if (reachable[idx] === 0 && alphaMap[idx] < 245) {
        reachable[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < width; x++) {
      tryEnqueue(x);
      tryEnqueue((height - 1) * width + x);
    }
    for (let y = 1; y < height - 1; y++) {
      tryEnqueue(y * width);
      tryEnqueue(y * width + (width - 1));
    }

    while (head < tail) {
      const cur = queue[head++];
      const x = cur % width;
      const y = (cur - x) / width;

      if (x > 0) tryEnqueue(cur - 1);
      if (x + 1 < width) tryEnqueue(cur + 1);
      if (y > 0) tryEnqueue(cur - width);
      if (y + 1 < height) tryEnqueue(cur + width);
    }

    for (let i = 0; i < pixelCount; i++) {
      if (reachable[i] === 0) {
        alphaMap[i] = source[i * 4 + 3];
      }
    }
  }

  // Optional edge choke (morphological erosion on alpha boundary to clean JPEG ringing)
  let workingAlpha = alphaMap;
  const chokeSteps = Math.max(0, Math.min(3, Math.round(options.edgeChoke)));
  for (let step = 0; step < chokeSteps; step++) {
    const nextAlpha = new Uint8Array(pixelCount);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        const a = workingAlpha[idx];
        if (a === 0) {
          nextAlpha[idx] = 0;
          continue;
        }
        let minNeighbor = a;
        if (x > 0 && workingAlpha[idx - 1] < minNeighbor) minNeighbor = workingAlpha[idx - 1];
        if (x + 1 < width && workingAlpha[idx + 1] < minNeighbor) minNeighbor = workingAlpha[idx + 1];
        if (y > 0 && workingAlpha[idx - width] < minNeighbor) minNeighbor = workingAlpha[idx - width];
        if (y + 1 < height && workingAlpha[idx + width] < minNeighbor) minNeighbor = workingAlpha[idx + width];

        // Soft choke: blend toward minNeighbor to tighten halo without chewing thin strokes
        nextAlpha[idx] = minNeighbor === 0 ? Math.floor(a * 0.25) : Math.min(a, minNeighbor);
      }
    }
    workingAlpha = nextAlpha;
  }

  // Apply manual brush overrides if present
  if (manualMask && manualMask.length === pixelCount) {
    for (let i = 0; i < pixelCount; i++) {
      if (manualMask[i] === 1) {
        workingAlpha[i] = source[i * 4 + 3];
      } else if (manualMask[i] === -1) {
        workingAlpha[i] = 0;
      }
    }
  }

  // Build 2-pixel background-proximity mask for localized despill so interior green foliage stays vibrant
  const despillStrength = Math.max(0, Math.min(1, options.despill / 100));
  const shouldDespill = despillStrength > 0 && (screenType === 'green' || screenType === 'blue');
  let nearBg: Uint8Array | null = null;

  if (shouldDespill) {
    nearBg = new Uint8Array(pixelCount);
    const radius = 2;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        const a = workingAlpha[idx];
        if (a === 0) continue;
        if (a < 250) {
          nearBg[idx] = 1;
          continue;
        }
        let foundBg = false;
        const yMin = Math.max(0, y - radius);
        const yMax = Math.min(height - 1, y + radius);
        const xMin = Math.max(0, x - radius);
        const xMax = Math.min(width - 1, x + radius);
        for (let ny = yMin; ny <= yMax && !foundBg; ny++) {
          const nRow = ny * width;
          for (let nx = xMin; nx <= xMax; nx++) {
            if (workingAlpha[nRow + nx] < 120) {
              foundBg = true;
              break;
            }
          }
        }
        if (foundBg) {
          nearBg[idx] = 1;
        }
      }
    }
  }

  // Write final RGBA with localized spill suppression
  for (let i = 0; i < pixelCount; i++) {
    const p = i * 4;
    const finalA = workingAlpha[i];
    output[p + 3] = finalA;

    if (finalA === 0) {
      output[p] = 0;
      output[p + 1] = 0;
      output[p + 2] = 0;
      continue;
    }

    if (shouldDespill && nearBg && nearBg[i] === 1 && (!manualMask || manualMask[i] !== 1)) {
      const r = output[p];
      const g = output[p + 1];
      const b = output[p + 2];

      if (screenType === 'green') {
        const limit = Math.max(r, b);
        if (g > limit) {
          const excess = g - limit;
          // Suppress green spill proportionally to despill strength
          const suppressedG = g - excess * despillStrength;
          // Slightly lift luminance neutralization on very thin semi-transparent fringes
          output[p + 1] = clampByte(suppressedG);
        }
      } else if (screenType === 'blue') {
        const limit = Math.max(r, g);
        if (b > limit) {
          const excess = b - limit;
          output[p + 2] = clampByte(b - excess * despillStrength);
        }
      }
    }
  }

  return output;
}

export function calculateTransparencyStats(
  rgba: Uint8ClampedArray,
): { totalPixels: number; transparentPixels: number; opaquePixels: number; transparentPercent: number } {
  const totalPixels = Math.floor(rgba.length / 4);
  if (totalPixels === 0) {
    return { totalPixels: 0, transparentPixels: 0, opaquePixels: 0, transparentPercent: 0 };
  }
  let transparentPixels = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 16) {
      transparentPixels++;
    }
  }
  const opaquePixels = totalPixels - transparentPixels;
  const transparentPercent = Math.round((transparentPixels / totalPixels) * 1000) / 10;
  return { totalPixels, transparentPixels, opaquePixels, transparentPercent };
}
