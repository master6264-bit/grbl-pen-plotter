/**
 * Single-Line Vector Stroke Font for Text-to-Path Conversion.
 *
 * Designed specifically for 2D pen plotters: each glyph is defined as one or more
 * open/closed polylines on a 0..6 width x 0..9 height grid, scaled by fontSize (mm).
 */

const GLYPHS = {
  ' ': { w: 4, strokes: [] },
  A: { w: 6, strokes: [[[0, 0], [3, 9], [6, 0]], [[1.2, 3.2], [4.8, 3.2]]] },
  B: { w: 6, strokes: [[[0, 0], [0, 9], [4, 9], [5.5, 7.8], [5.5, 5.7], [4, 4.5], [0, 4.5]], [[4, 4.5], [5.8, 3.4], [5.8, 1.2], [4, 0], [0, 0]]] },
  C: { w: 6, strokes: [[[5.8, 7.5], [4.5, 9], [1.5, 9], [0, 7.2], [0, 1.8], [1.5, 0], [4.5, 0], [5.8, 1.5]]] },
  D: { w: 6, strokes: [[[0, 0], [0, 9], [3.8, 9], [5.8, 7], [5.8, 2], [3.8, 0], [0, 0]]] },
  E: { w: 5.5, strokes: [[[5.5, 9], [0, 9], [0, 0], [5.5, 0]], [[0, 4.5], [4.2, 4.5]]] },
  F: { w: 5.5, strokes: [[[5.5, 9], [0, 9], [0, 0]], [[0, 4.5], [4.2, 4.5]]] },
  G: { w: 6, strokes: [[[5.8, 7.5], [4.5, 9], [1.5, 9], [0, 7.2], [0, 1.8], [1.5, 0], [4.8, 0], [5.8, 1.5], [5.8, 4.2], [3.2, 4.2]]] },
  H: { w: 6, strokes: [[[0, 0], [0, 9]], [[6, 0], [6, 9]], [[0, 4.5], [6, 4.5]]] },
  I: { w: 4, strokes: [[[0.5, 9], [3.5, 9]], [[2, 9], [2, 0]], [[0.5, 0], [3.5, 0]]] },
  J: { w: 5.5, strokes: [[[5, 9], [5, 2], [3.5, 0], [1.5, 0], [0, 1.8]]] },
  K: { w: 6, strokes: [[[0, 0], [0, 9]], [[5.8, 9], [0, 3.8]], [[1.8, 5.4], [6, 0]]] },
  L: { w: 5.5, strokes: [[[0, 9], [0, 0], [5.5, 0]]] },
  M: { w: 6.5, strokes: [[[0, 0], [0, 9], [3.25, 3.5], [6.5, 9], [6.5, 0]]] },
  N: { w: 6, strokes: [[[0, 0], [0, 9], [6, 0], [6, 9]]] },
  O: { w: 6, strokes: [[[1.5, 9], [4.5, 9], [6, 7.2], [6, 1.8], [4.5, 0], [1.5, 0], [0, 1.8], [0, 7.2], [1.5, 9]]] },
  P: { w: 6, strokes: [[[0, 0], [0, 9], [4.2, 9], [5.8, 7.6], [5.8, 5.7], [4.2, 4.5], [0, 4.5]]] },
  Q: { w: 6, strokes: [[[1.5, 9], [4.5, 9], [6, 7.2], [6, 1.8], [4.5, 0], [1.5, 0], [0, 1.8], [0, 7.2], [1.5, 9]], [[3.6, 2.2], [6.2, -0.5]]] },
  R: { w: 6, strokes: [[[0, 0], [0, 9], [4.2, 9], [5.8, 7.6], [5.8, 5.7], [4.2, 4.5], [0, 4.5]], [[3.2, 4.5], [6, 0]]] },
  S: { w: 6, strokes: [[[5.6, 7.6], [4.2, 9], [1.5, 9], [0.2, 7.6], [0.2, 5.8], [1.5, 4.8], [4.5, 4.2], [5.8, 3], [5.8, 1.2], [4.5, 0], [1.5, 0], [0, 1.4]]] },
  T: { w: 6, strokes: [[[0, 9], [6, 9]], [[3, 9], [3, 0]]] },
  U: { w: 6, strokes: [[[0, 9], [0, 1.8], [1.5, 0], [4.5, 0], [6, 1.8], [6, 9]]] },
  V: { w: 6, strokes: [[[0, 9], [3, 0], [6, 9]]] },
  W: { w: 7, strokes: [[[0, 9], [1.6, 0], [3.5, 5.5], [5.4, 0], [7, 9]]] },
  X: { w: 6, strokes: [[[0, 9], [6, 0]], [[6, 9], [0, 0]]] },
  Y: { w: 6, strokes: [[[0, 9], [3, 4.5], [6, 9]], [[3, 4.5], [3, 0]]] },
  Z: { w: 6, strokes: [[[0, 9], [6, 9], [0, 0], [6, 0]]] },
  '0': { w: 6, strokes: [[[1.5, 9], [4.5, 9], [6, 7.2], [6, 1.8], [4.5, 0], [1.5, 0], [0, 1.8], [0, 7.2], [1.5, 9]], [[0.5, 1], [5.5, 8]]] },
  '1': { w: 4.5, strokes: [[[0.8, 7.2], [2.5, 9], [2.5, 0]], [[0.8, 0], [4.2, 0]]] },
  '2': { w: 6, strokes: [[[0.2, 7.2], [1.5, 9], [4.5, 9], [5.8, 7.5], [5.8, 5.5], [0, 0], [6, 0]]] },
  '3': { w: 6, strokes: [[[0.2, 7.6], [1.5, 9], [4.5, 9], [5.8, 7.6], [5.8, 5.8], [4.2, 4.6], [2.2, 4.6]], [[4.2, 4.6], [5.8, 3.4], [5.8, 1.4], [4.5, 0], [1.5, 0], [0.2, 1.4]]] },
  '4': { w: 6, strokes: [[[4.5, 0], [4.5, 9], [0, 3], [6, 3]]] },
  '5': { w: 6, strokes: [[[5.6, 9], [0.4, 9], [0.4, 5], [4.4, 5], [5.8, 3.6], [5.8, 1.4], [4.4, 0], [1.4, 0], [0, 1.4]]] },
  '6': { w: 6, strokes: [[[5.4, 7.8], [4.2, 9], [1.6, 9], [0.2, 7.2], [0.2, 1.6], [1.6, 0], [4.4, 0], [5.8, 1.4], [5.8, 3.6], [4.4, 4.8], [0.2, 4.8]]] },
  '7': { w: 6, strokes: [[[0, 9], [6, 9], [2, 0]]] },
  '8': { w: 6, strokes: [[[1.5, 4.6], [0.2, 5.8], [0.2, 7.6], [1.5, 9], [4.5, 9], [5.8, 7.6], [5.8, 5.8], [4.5, 4.6], [1.5, 4.6], [0, 3.2], [0, 1.4], [1.5, 0], [4.5, 0], [6, 1.4], [6, 3.2], [4.5, 4.6]]] },
  '9': { w: 6, strokes: [[[0.4, 1.2], [1.6, 0], [4.4, 0], [5.8, 1.8], [5.8, 7.4], [4.4, 9], [1.6, 9], [0.2, 7.6], [0.2, 5.4], [1.6, 4.2], [5.8, 4.2]]] },
  '-': { w: 4.5, strokes: [[[0.5, 4.5], [4, 4.5]]] },
  '+': { w: 5, strokes: [[[0.5, 4.5], [4.5, 4.5]], [[2.5, 2.5], [2.5, 6.5]]] },
  '.': { w: 2.5, strokes: [[[1, 0.5], [1.5, 0.5], [1.5, 0], [1, 0], [1, 0.5]]] },
  ',': { w: 2.5, strokes: [[[1.5, 0.5], [1, -1]]] },
  ':': { w: 2.5, strokes: [[[1, 5.5], [1.5, 5.5], [1.5, 5], [1, 5], [1, 5.5]], [[1, 0.5], [1.5, 0.5], [1.5, 0], [1, 0], [1, 0.5]]] },
  '/': { w: 5, strokes: [[[0, 0], [5, 9]]] },
  '(': { w: 3.5, strokes: [[[3, 9], [1.2, 6.8], [1.2, 2.2], [3, 0]]] },
  ')': { w: 3.5, strokes: [[[0.5, 9], [2.3, 6.8], [2.3, 2.2], [0.5, 0]]] },
  '_': { w: 5.5, strokes: [[[0, 0], [5.5, 0]]] },
};

// Fallback lowercase mapping to scaled-down uppercase or custom lowercase where clean
function getGlyph(ch) {
  if (GLYPHS[ch]) {
    return { glyph: GLYPHS[ch], scaleY: 1, scaleX: 1 };
  }
  const upper = ch.toUpperCase();
  if (GLYPHS[upper]) {
    return { glyph: GLYPHS[upper], scaleY: 0.72, scaleX: 0.85 };
  }
  return { glyph: GLYPHS[' '], scaleY: 1, scaleX: 1 };
}

/**
 * Convert a text string into an array of polylines in mm coordinates.
 * Note: Y increases upward in plotter/CNC coordinates, so baseline is y=0 and cap height is fontSize.
 */
export function textToPolylines(text, { x = 0, y = 0, fontSize = 12, letterSpacing = 1.6, lineHeight = 1.4 } = {}) {
  const str = String(text || '');
  const scale = fontSize / 9;
  const polylines = [];

  const lines = str.split(/\r?\n/);
  lines.forEach((line, lineIdx) => {
    let cursorX = x;
    const baselineY = y - lineIdx * fontSize * lineHeight;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const { glyph, scaleX, scaleY } = getGlyph(ch);
      const originX = cursorX;
      for (const stroke of glyph.strokes) {
        const pts = stroke.map(([gx, gy]) => ({
          x: originX + gx * scale * scaleX,
          y: baselineY + gy * scale * scaleY,
        }));
        if (pts.length >= 2) {
          polylines.push(pts);
        }
      }
      cursorX += (glyph.w * scaleX + letterSpacing) * scale;
    }
  });

  return polylines;
}
