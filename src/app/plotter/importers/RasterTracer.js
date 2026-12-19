/**
 * Threshold-Based Raster Image-to-Vector Tracer (PNG/JPG -> Polylines).
 *
 * Uses grayscale luminance thresholding + marching-squares contour edge extraction
 * + segment chaining + Ramer-Douglas-Peucker simplification.
 * Pure JS with zero native dependencies, testable in Node/Jest and Browser.
 */

import { computeBounds, simplifyPolyline } from '../drawing/Geometry';

/**
 * Trace an RGBA ImageData-like object `{ width, height, data }` into polylines (mm, Y-up).
 */
export function traceRasterImageData(imageData, {
  fileName = 'imported.png',
  sourceDataUrl = null,
  threshold = 128,
  invert = false,
  targetWidthMm = 100,
  simplifyToleranceMm = 0.2,
  minPathPoints = 3,
} = {}) {
  const { width, height, data } = imageData;
  if (!width || !height || !data) {
    return {
      type: 'raster',
      name: fileName,
      polylines: [],
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 },
      traceOptions: { threshold, invert, targetWidthMm, simplifyToleranceMm },
      sourceFile: { kind: 'raster', fileName, dataUrl: sourceDataUrl, width, height },
    };
  }

  // 1. Binarize image (1 = dark/ink, 0 = light/background)
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3] != null ? data[idx + 3] : 255;
      if (a < 32) {
        mask[y * width + x] = 0;
        continue;
      }
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const isInk = invert ? lum >= threshold : lum < threshold;
      mask[y * width + x] = isInk ? 1 : 0;
    }
  }

  const getPixel = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return mask[y * width + x];
  };

  // 2. Extract contour segments via boundary transitions (marching squares / pixel edges)
  const segments = [];
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x <= width; x++) {
      const tl = getPixel(x - 1, y - 1);
      const tr = getPixel(x, y - 1);
      const bl = getPixel(x - 1, y);
      const br = getPixel(x, y);

      // Horizontal edge between (x, y) and (x+1, y)
      if (x < width) {
        const above = getPixel(x, y - 1);
        const below = getPixel(x, y);
        if (above !== below) {
          segments.push([x, y, x + 1, y]);
        }
      }
      // Vertical edge between (x, y) and (x, y+1)
      if (y < height) {
        const left = getPixel(x - 1, y);
        const right = getPixel(x, y);
        if (left !== right) {
          segments.push([x, y, x, y + 1]);
        }
      }
      void tl;
      void tr;
      void bl;
      void br;
    }
  }

  // 3. Chain connected grid segments into polylines
  const key = (x, y) => `${x},${y}`;
  const adj = new Map();
  const used = new Uint8Array(segments.length);

  segments.forEach((seg, idx) => {
    const k1 = key(seg[0], seg[1]);
    const k2 = key(seg[2], seg[3]);
    if (!adj.has(k1)) adj.set(k1, []);
    if (!adj.has(k2)) adj.set(k2, []);
    adj.get(k1).push({ idx, nx: seg[2], ny: seg[3] });
    adj.get(k2).push({ idx, nx: seg[0], ny: seg[1] });
  });

  const pixelPolylines = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const seg = segments[i];
    const chain = [{ x: seg[0], y: seg[1] }, { x: seg[2], y: seg[3] }];

    // Extend forward
    let tail = chain[chain.length - 1];
    while (true) {
      const neighbors = adj.get(key(tail.x, tail.y)) || [];
      const next = neighbors.find((n) => !used[n.idx]);
      if (!next) break;
      used[next.idx] = 1;
      tail = { x: next.nx, y: next.ny };
      chain.push(tail);
    }

    // Extend backward
    let head = chain[0];
    while (true) {
      const neighbors = adj.get(key(head.x, head.y)) || [];
      const prev = neighbors.find((n) => !used[n.idx]);
      if (!prev) break;
      used[prev.idx] = 1;
      head = { x: prev.nx, y: prev.ny };
      chain.unshift(head);
    }

    if (chain.length >= minPathPoints) {
      pixelPolylines.push(chain);
    }
  }

  // 4. Scale to mm (Y-up) and simplify
  const scale = targetWidthMm / width;
  const targetHeightMm = height * scale;

  const polylines = pixelPolylines
    .map((poly) => {
      const mmPoly = poly.map((p) => ({
        x: p.x * scale,
        y: targetHeightMm - p.y * scale,
      }));
      return simplifyPolyline(mmPoly, simplifyToleranceMm);
    })
    .filter((poly) => poly.length >= 2);

  return {
    type: 'raster',
    name: fileName.replace(/\.(png|jpg|jpeg|webp)$/i, ''),
    polylines,
    bounds: computeBounds(polylines),
    traceOptions: { threshold, invert, targetWidthMm, simplifyToleranceMm },
    sourceFile: {
      kind: 'raster',
      fileName,
      dataUrl: sourceDataUrl,
      width,
      height,
    },
  };
}
