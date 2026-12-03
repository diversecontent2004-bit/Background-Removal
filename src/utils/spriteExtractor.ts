export interface BoundingBox {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  pixelArea: number;
}

export interface ExtractOptions {
  /** Minimum alpha (0..255) to count a pixel as foreground */
  alphaThreshold?: number;
  /** Minimum connected pixel count to ignore tiny dust specks */
  minArea?: number;
  /** Merge separate components within this pixel gap into a single object */
  mergeGap?: number;
  /** Extra transparent padding around each cropped bounding box */
  padding?: number;
  /** Reading order within rows: 'rtl' places right-most item first to match RTL grids */
  rowDirection?: 'rtl' | 'ltr';
}

interface RawBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
}

function boxesOverlapWithinGap(a: RawBox, b: RawBox, gap: number): boolean {
  return !(
    a.maxX + gap < b.minX ||
    b.maxX + gap < a.minX ||
    a.maxY + gap < b.minY ||
    b.maxY + gap < a.minY
  );
}

/**
 * Detects individual non-transparent objects via 8-connected BFS + iterative proximity merging.
 * Automatically groups nearby fragments (such as detached cables, paper sheets, or leaf tips)
 * into clean per-object bounding boxes sorted naturally row-by-row.
 */
export function extractObjects(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: ExtractOptions = {},
): BoundingBox[] {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return [];
  }

  const alphaThreshold = options.alphaThreshold ?? 28;
  const minArea = options.minArea ?? 220;
  const mergeGap = options.mergeGap ?? 6;
  const padding = options.padding ?? 8;
  const rowDirection = options.rowDirection ?? 'rtl';

  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  const rawBoxes: RawBox[] = [];

  for (let start = 0; start < total; start++) {
    if (visited[start] !== 0) continue;
    if (rgba[start * 4 + 3] < alphaThreshold) continue;

    visited[start] = 1;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;

    let minX = start % width;
    let maxX = minX;
    let minY = (start - minX) / width;
    let maxY = minY;
    let area = 0;

    while (head < tail) {
      const idx = queue[head++];
      area++;
      const x = idx % width;
      const y = (idx - x) / width;

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      // 8-neighborhood flood fill
      const yStart = y > 0 ? y - 1 : 0;
      const yEnd = y + 1 < height ? y + 1 : height - 1;
      const xStart = x > 0 ? x - 1 : 0;
      const xEnd = x + 1 < width ? x + 1 : width - 1;

      for (let ny = yStart; ny <= yEnd; ny++) {
        const nRow = ny * width;
        for (let nx = xStart; nx <= xEnd; nx++) {
          const nIdx = nRow + nx;
          if (visited[nIdx] === 0 && rgba[nIdx * 4 + 3] >= alphaThreshold) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    if (area >= 12) {
      rawBoxes.push({ minX, minY, maxX, maxY, area });
    }
  }

  // Merge boxes within `mergeGap` iteratively until stable
  let merged = rawBoxes;
  if (mergeGap >= 0 && merged.length > 1) {
    let changed = true;
    while (changed) {
      changed = false;
      const next: RawBox[] = [];
      const consumed = new Uint8Array(merged.length);

      for (let i = 0; i < merged.length; i++) {
        if (consumed[i]) continue;
        let current = { ...merged[i] };
        consumed[i] = 1;

        let grew = true;
        while (grew) {
          grew = false;
          for (let j = i + 1; j < merged.length; j++) {
            if (consumed[j]) continue;
            if (boxesOverlapWithinGap(current, merged[j], mergeGap)) {
              current = {
                minX: Math.min(current.minX, merged[j].minX),
                minY: Math.min(current.minY, merged[j].minY),
                maxX: Math.max(current.maxX, merged[j].maxX),
                maxY: Math.max(current.maxY, merged[j].maxY),
                area: current.area + merged[j].area,
              };
              consumed[j] = 1;
              grew = true;
              changed = true;
            }
          }
        }
        next.push(current);
      }
      merged = next;
    }
  }

  // Filter out dust specks smaller than minArea after merging
  const filtered = merged.filter((box) => box.area >= minArea);

  // Sort into visual rows (top-to-bottom), then by rowDirection inside each row
  const withCenter = filtered.map((box) => ({
    box,
    cx: (box.minX + box.maxX) / 2,
    cy: (box.minY + box.maxY) / 2,
    h: box.maxY - box.minY + 1,
  }));

  withCenter.sort((a, b) => a.cy - b.cy);

  const rows: typeof withCenter[] = [];
  for (const item of withCenter) {
    let placed = false;
    for (const row of rows) {
      const avgCy = row.reduce((sum, r) => sum + r.cy, 0) / row.length;
      const maxRowH = row.reduce((m, r) => Math.max(m, r.h), 0);
      if (Math.abs(item.cy - avgCy) <= Math.max(item.h, maxRowH) * 0.55) {
        row.push(item);
        placed = true;
        break;
      }
    }
    if (!placed) {
      rows.push([item]);
    }
  }

  const ordered: RawBox[] = [];
  for (const row of rows) {
    row.sort((a, b) => (rowDirection === 'rtl' ? b.cx - a.cx : a.cx - b.cx));
    for (const item of row) {
      ordered.push(item.box);
    }
  }

  return ordered.map((box, index) => {
    const x = Math.max(0, box.minX - padding);
    const y = Math.max(0, box.minY - padding);
    const right = Math.min(width - 1, box.maxX + padding);
    const bottom = Math.min(height - 1, box.maxY + padding);
    return {
      id: index + 1,
      x,
      y,
      width: right - x + 1,
      height: bottom - y + 1,
      pixelArea: box.area,
    };
  });
}
