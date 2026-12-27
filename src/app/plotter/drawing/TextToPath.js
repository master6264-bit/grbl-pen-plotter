import { getHandwritingPreset, seededJitter } from './HandwritingFonts';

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

function measureWordWidth(word, scale, letterSpacing) {
  let w = 0;
  for (let i = 0; i < word.length; i++) {
    const { glyph, scaleX } = getGlyph(word[i]);
    w += (glyph.w * scaleX + letterSpacing) * scale;
  }
  return w;
}

/**
 * Convert a multi-paragraph handwriting block into single-stroke polylines (mm).
 * Supports word wrapping, alignment, indentation, margins, slant, and seeded
 * handwriting variations (baseline, rotation, spacing).
 */
export function paragraphToPolylines(opts = {}) {
  const preset = getHandwritingPreset(opts.preset || 'natural');
  const d = preset.defaults;

  const text = String(opts.text != null ? opts.text : '');
  if (!text.trim()) {
    return [];
  }

  const x = Number(opts.x) || 0;
  const y = Number(opts.y) || 0;
  const fontSize = Math.max(2, Number(opts.fontSize) || d.fontSize);
  const letterSpacing = opts.letterSpacing != null ? Number(opts.letterSpacing) : d.letterSpacing;
  const wordSpacing = opts.wordSpacing != null ? Number(opts.wordSpacing) : d.wordSpacing;
  const lineHeight = Math.max(1, Number(opts.lineHeight) || d.lineHeight);
  const paragraphSpacing = opts.paragraphSpacing != null ? Number(opts.paragraphSpacing) : d.paragraphSpacing;
  const maxWidth = Math.max(20, Number(opts.maxWidth) || 160);
  const leftMargin = Math.max(0, Number(opts.leftMargin) || 0);
  const rightMargin = Math.max(0, Number(opts.rightMargin) || 0);
  const firstLineIndent = Number(opts.firstLineIndent) || 0;
  const align = opts.align || 'left';
  const slantDeg = opts.slantDeg != null ? Number(opts.slantDeg) : d.slantDeg;
  const baselineJitter = opts.baselineJitter != null ? Number(opts.baselineJitter) : d.baselineJitter;
  const rotationJitter = opts.rotationJitter != null ? Number(opts.rotationJitter) : d.rotationJitter;
  const spacingJitter = opts.spacingJitter != null ? Number(opts.spacingJitter) : d.spacingJitter;
  const rotationDeg = Number(opts.rotationDeg) || 0;

  const scale = fontSize / 9;
  const spaceAdv = 5 * scale * wordSpacing;
  const availWidth = Math.max(15, maxWidth - leftMargin - rightMargin);
  const slantTan = Math.tan((slantDeg * Math.PI) / 180);

  const paragraphs = text.split(/\r?\n/);
  const wrappedLines = [];

  paragraphs.forEach((para, pIdx) => {
    if (para.trim() === '') {
      wrappedLines.push({ words: [], isFirstInPara: true, isBlank: true });
      return;
    }
    const words = para.trim().split(/\s+/);
    let currentLine = [];
    let currentW = 0;
    let isFirst = true;

    for (const word of words) {
      const wordW = measureWordWidth(word, scale, letterSpacing);
      const lineLimit = isFirst ? Math.max(10, availWidth - firstLineIndent) : availWidth;
      const needed = currentLine.length === 0 ? wordW : currentW + spaceAdv + wordW;

      if (currentLine.length > 0 && needed > lineLimit) {
        wrappedLines.push({
          words: currentLine,
          width: currentW,
          isFirstInPara: isFirst,
          isBlank: false,
        });
        currentLine = [word];
        currentW = wordW;
        isFirst = false;
      } else {
        currentLine.push(word);
        currentW = needed;
      }
    }

    if (currentLine.length > 0) {
      wrappedLines.push({
        words: currentLine,
        width: currentW,
        isFirstInPara: isFirst,
        isBlank: false,
      });
    }

    if (pIdx < paragraphs.length - 1) {
      wrappedLines.push({ words: [], isFirstInPara: false, isBlank: true, isParaGap: true });
    }
  });

  const polylines = [];
  let cursorY = y;
  let globalCharIdx = 0;

  for (const lineObj of wrappedLines) {
    if (lineObj.isBlank) {
      cursorY -= lineObj.isParaGap ? paragraphSpacing : fontSize * lineHeight * 0.6;
      continue;
    }

    const indent = lineObj.isFirstInPara ? firstLineIndent : 0;
    let startX = x + leftMargin + indent;
    if (align === 'center') {
      startX = x + leftMargin + Math.max(0, (availWidth - lineObj.width) / 2);
    } else if (align === 'right') {
      startX = x + leftMargin + Math.max(0, availWidth - lineObj.width);
    }

    let cursorX = startX;
    for (let wIdx = 0; wIdx < lineObj.words.length; wIdx++) {
      const word = lineObj.words[wIdx];
      for (let cIdx = 0; cIdx < word.length; cIdx++) {
        const ch = word[cIdx];
        const { glyph, scaleX, scaleY } = getGlyph(ch);
        const dyJitter = seededJitter(globalCharIdx, 1) * baselineJitter;
        const rotJitterRad = (seededJitter(globalCharIdx, 2) * rotationJitter * Math.PI) / 180;
        const dxJitter = seededJitter(globalCharIdx, 3) * spacingJitter * scale;
        const cosR = Math.cos(rotJitterRad);
        const sinR = Math.sin(rotJitterRad);
        const cx = (glyph.w * scaleX * scale) / 2;
        const cy = (4.5 * scaleY * scale);

        const curX = cursorX;
        const curY = cursorY;
        for (const stroke of glyph.strokes) {
          const pts = stroke.map(([gx, gy]) => {
            const lx = gx * scale * scaleX + gy * scale * scaleY * slantTan;
            const ly = gy * scale * scaleY;
            const rx = cx + (lx - cx) * cosR - (ly - cy) * sinR;
            const ry = cy + (lx - cx) * sinR + (ly - cy) * cosR;
            return {
              x: curX + rx + dxJitter,
              y: curY + ry + dyJitter,
            };
          });
          if (pts.length >= 2) {
            polylines.push(pts);
          }
        }

        cursorX += (glyph.w * scaleX + letterSpacing) * scale + dxJitter;
        globalCharIdx += 1;
      }

      if (wIdx < lineObj.words.length - 1) {
        cursorX += spaceAdv + seededJitter(globalCharIdx, 4) * spacingJitter * scale;
        globalCharIdx += 1;
      }
    }

    cursorY -= fontSize * lineHeight;
  }

  if (Math.abs(rotationDeg) > 0.001) {
    const rad = (rotationDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    return polylines.map((poly) => poly.map((pt) => {
      const dx = pt.x - x;
      const dy = pt.y - y;
      return {
        x: x + dx * cosA - dy * sinA,
        y: y + dx * sinA + dy * cosA,
      };
    }));
  }

  return polylines;
}
