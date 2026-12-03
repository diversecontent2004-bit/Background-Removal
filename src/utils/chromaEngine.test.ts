import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChromaKey,
  calculateTransparencyStats,
  DEFAULT_CHROMA_OPTIONS,
  detectKeyColor,
  detectScreenType,
  hexToRgb,
  rgbToHex,
} from './chromaEngine';
import { extractObjects } from './spriteExtractor';
import { buildZip, crc32 } from './zipBuilder';

function makeSolidImage(width: number, height: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = i * 4;
    data[p] = r;
    data[p + 1] = g;
    data[p + 2] = b;
    data[p + 3] = a;
  }
  return data;
}

function paintRect(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  for (let py = y; py < y + h; py++) {
    for (let px = x; px < x + w; px++) {
      const p = (py * width + px) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
    }
  }
}

test('color hex conversion and screen type detection', () => {
  assert.equal(rgbToHex({ r: 0, g: 255, b: 0 }), '#00FF00');
  assert.deepEqual(hexToRgb('#0f766e'), { r: 15, g: 118, b: 110 });
  assert.equal(detectScreenType({ r: 2, g: 252, b: 4 }), 'green');
  assert.equal(detectScreenType({ r: 10, g: 30, b: 245 }), 'blue');
  assert.equal(detectScreenType({ r: 250, g: 250, b: 250 }), 'other');
});

test('detectKeyColor identifies border green screen despite center objects', () => {
  const w = 40;
  const h = 40;
  const img = makeSolidImage(w, h, 4, 250, 6);
  paintRect(img, w, 10, 10, 20, 20, 140, 95, 55);
  const key = detectKeyColor(img, w, h);
  assert.deepEqual(key, { r: 4, g: 250, b: 6 });
});

test('applyChromaKey removes neon green while preserving natural fern foliage green', () => {
  const w = 30;
  const h = 30;
  // Neon green background
  const img = makeSolidImage(w, h, 0, 255, 0);
  // Dark ink outline (6..23)
  paintRect(img, w, 6, 6, 18, 18, 22, 26, 18);
  // Natural fern green interior (9..20)
  paintRect(img, w, 9, 9, 12, 12, 85, 142, 55);

  const out = applyChromaKey(img, w, h, {
    ...DEFAULT_CHROMA_OPTIONS,
    keyColor: { r: 0, g: 255, b: 0 },
  });

  // Corner background must be fully transparent
  assert.equal(out[3], 0);
  // Interior fern pixel (15, 15) must remain 100% opaque AND keep its natural green untouched by edge despill
  const centerIdx = (15 * w + 15) * 4;
  assert.equal(out[centerIdx + 3], 255);
  assert.equal(out[centerIdx], 85);
  assert.equal(out[centerIdx + 1], 142);
  assert.equal(out[centerIdx + 2], 55);
});

test('applyChromaKey respects contiguousOnly and manualMask overrides', () => {
  const w = 24;
  const h = 24;
  // Green background with closed brown ring containing a green hole
  const img = makeSolidImage(w, h, 0, 255, 0);
  paintRect(img, w, 4, 4, 16, 16, 120, 80, 40);
  paintRect(img, w, 8, 8, 8, 8, 0, 255, 0);

  const globalOut = applyChromaKey(img, w, h, {
    ...DEFAULT_CHROMA_OPTIONS,
    edgeChoke: 0,
    contiguousOnly: false,
  });
  const holeIdx = (12 * w + 12) * 4;
  assert.equal(globalOut[holeIdx + 3], 0, 'global mode removes interior green holes');

  const contiguousOut = applyChromaKey(img, w, h, {
    ...DEFAULT_CHROMA_OPTIONS,
    edgeChoke: 0,
    contiguousOnly: true,
  });
  assert.equal(contiguousOut[holeIdx + 3], 255, 'contiguous mode preserves enclosed interior holes');

  const mask = new Int8Array(w * h);
  mask[12 * w + 12] = 1; // force keep
  mask[5 * w + 5] = -1; // force erase on brown ring
  const maskedOut = applyChromaKey(
    img,
    w,
    h,
    { ...DEFAULT_CHROMA_OPTIONS, edgeChoke: 0, contiguousOnly: false },
    mask,
  );
  assert.equal(maskedOut[holeIdx + 3], 255);
  assert.equal(maskedOut[(5 * w + 5) * 4 + 3], 0);
});

test('extractObjects detects 9 grid items, merges nearby fragments, and orders RTL row-by-row', () => {
  const w = 360;
  const h = 360;
  const rgba = makeSolidImage(w, h, 0, 0, 0, 0);

  // Paint 3x3 grid of 40x40 objects spaced well apart
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const ox = 25 + col * 115;
      const oy = 25 + row * 115;
      paintRect(rgba, w, ox, oy, 40, 40, 150, 110, 80, 255);
    }
  }
  // Add a small detached mouse fragment 10px from top-center object
  paintRect(rgba, w, 140 + 48, 45, 14, 14, 180, 180, 180, 255);
  // Add a tiny 3x3 dust speck far away (should be ignored by minArea)
  paintRect(rgba, w, 5, 5, 3, 3, 255, 255, 255, 255);

  const boxes = extractObjects(rgba, w, h, {
    minArea: 120,
    mergeGap: 18,
    padding: 4,
    rowDirection: 'rtl',
  });

  assert.equal(boxes.length, 9);
  // First item in RTL order should be top-right (row 0, col 2 -> x around 255)
  assert.ok(boxes[0].x > 200 && boxes[0].y < 50);
  // Second item should be top-center with merged fragment (width > 55)
  assert.ok(boxes[1].width > 55);
  // Last item should be bottom-left (row 2, col 0 -> x < 50, y > 200)
  assert.ok(boxes[8].x < 50 && boxes[8].y > 200);

  const stats = calculateTransparencyStats(rgba);
  assert.ok(stats.transparentPercent > 80);
});

test('extractObjects keeps closely stacked objects (12px gap) separate under default mergeGap', () => {
  const w = 120;
  const h = 220;
  const rgba = makeSolidImage(w, h, 0, 0, 0, 0);
  paintRect(rgba, w, 20, 10, 60, 50, 140, 100, 60, 255);
  paintRect(rgba, w, 20, 72, 60, 50, 200, 200, 190, 255);
  paintRect(rgba, w, 20, 134, 60, 50, 110, 75, 45, 255);

  const boxes = extractObjects(rgba, w, h);
  assert.equal(boxes.length, 3);
});

test('buildZip produces valid PKZIP binary with UTF-8 filenames and accurate CRC32', () => {
  const payload = new TextEncoder().encode('hello transparent png');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const zip = buildZip([
    { name: 'صورة-1.png', data: payload },
    { name: 'صورة-2.png', data: new Uint8Array([137, 80, 78, 71]) },
  ]);

  const view = new DataView(zip.buffer);
  // Starts with Local File Header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // UTF-8 flag bit 11 set
  assert.equal(view.getUint16(6, true) & 0x0800, 0x0800);
  // Ends with EOCD signature PK\x05\x06 at length - 22
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  // Total entries count == 2
  assert.equal(view.getUint16(zip.length - 12, true), 2);
});
