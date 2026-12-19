/**
 * SVG Importer & Path Flattener.
 *
 * Pure JS SVG parser that converts SVG elements (<path>, <rect>, <circle>,
 * <ellipse>, <line>, <polyline>, <polygon>, <g transform="...">) into
 * plotter-space polylines (mm, Y-up) while preserving the original SVG source.
 */

import {
  approximateEllipse,
  computeBounds,
  flattenCubicBezier,
  flattenQuadraticBezier,
  simplifyPolyline,
} from '../drawing/Geometry';

const UNIT_TO_MM = {
  mm: 1,
  cm: 10,
  in: 25.4,
  pt: 25.4 / 72,
  pc: 25.4 / 6,
  px: 25.4 / 96,
};

function parseLengthMm(val, fallback = 100) {
  if (!val) {
    return fallback;
  }
  const m = String(val).trim().match(/^([+-]?[\d.]+(?:e[+-]?\d+)?)\s*(mm|cm|in|pt|pc|px)?$/i);
  if (!m) {
    return fallback;
  }
  const num = parseFloat(m[1]);
  const unit = (m[2] || 'px').toLowerCase();
  return num * (UNIT_TO_MM[unit] || UNIT_TO_MM.px);
}

function parseAttributes(attrStr) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    attrs[m[1]] = m[2] !== undefined ? m[2] : m[3];
  }
  return attrs;
}

function multiplyMatrix(a, b) {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function parseTransform(str) {
  let mat = [1, 0, 0, 1, 0, 0];
  if (!str) {
    return mat;
  }
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    const fn = m[1];
    const args = m[2].trim().split(/[\s,]+/).map(Number).filter((n) => !Number.isNaN(n));
    let next = [1, 0, 0, 1, 0, 0];
    if (fn === 'matrix' && args.length >= 6) {
      next = args.slice(0, 6);
    } else if (fn === 'translate') {
      next = [1, 0, 0, 1, args[0] || 0, args[1] || 0];
    } else if (fn === 'scale') {
      const sx = args[0] != null ? args[0] : 1;
      const sy = args[1] != null ? args[1] : sx;
      next = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate') {
      const angle = ((args[0] || 0) * Math.PI) / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const cx = args[1] || 0;
      const cy = args[2] || 0;
      next = [cos, sin, -sin, cos, cx - cx * cos + cy * sin, cy - cx * sin - cy * cos];
    }
    mat = multiplyMatrix(mat, next);
  }
  return mat;
}

function applyMatrix(pt, m) {
  return {
    x: m[0] * pt.x + m[2] * pt.y + m[4],
    y: m[1] * pt.x + m[3] * pt.y + m[5],
  };
}

function parsePointsList(str) {
  const nums = (str || '').trim().match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!nums) {
    return [];
  }
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push({ x: parseFloat(nums[i]), y: parseFloat(nums[i + 1]) });
  }
  return pts;
}

/**
 * Convert an SVG elliptical arc endpoint parameterization to polyline points.
 * Implements W3C SVG 1.1 F.6.5/F.6.6 center parameterization.
 */
function svgArcToPolyline(x1, y1, rxIn, ryIn, phiDeg, largeArcFlag, sweepFlag, x2, y2, segments = 24) {
  if (![x1, y1, rxIn, ryIn, phiDeg, x2, y2].every(Number.isFinite)) {
    return [];
  }
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) {
    return [];
  }
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6) {
    return [{ x: x2, y: y2 }];
  }

  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const x1p2 = x1p * x1p;
  const y1p2 = y1p * y1p;

  const lambda = x1p2 / rx2 + y1p2 / ry2;
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  const rx2Adj = rx * rx;
  const ry2Adj = ry * ry;
  const num = Math.max(0, rx2Adj * ry2Adj - rx2Adj * y1p2 - ry2Adj * x1p2);
  const den = rx2Adj * y1p2 + ry2Adj * x1p2;
  const factor = den > 1e-9 ? Math.sqrt(num / den) : 0;
  const sign = largeArcFlag === sweepFlag ? -1 : 1;
  const cxp = sign * factor * ((rx * y1p) / ry);
  const cyp = sign * factor * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vecAngle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = len > 1e-9 ? Math.max(-1, Math.min(1, dot / len)) : 1;
    const ang = Math.acos(ratio);
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry
  );

  if (!sweepFlag && dTheta > 0) {
    dTheta -= Math.PI * 2;
  } else if (sweepFlag && dTheta < 0) {
    dTheta += Math.PI * 2;
  }

  const steps = Math.max(4, Math.ceil((Math.abs(dTheta) / (Math.PI * 2)) * segments));
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const theta = theta1 + (dTheta * i) / steps;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    pts.push({
      x: cx + cosPhi * rx * cosT - sinPhi * ry * sinT,
      y: cy + sinPhi * rx * cosT + cosPhi * ry * sinT,
    });
  }
  return pts;
}

/**
 * Tokenize and flatten an SVG <path d="..."> attribute into polylines.
 */
export function parseSvgPathData(d) {
  const tokens = (d || '').match(/[a-zA-Z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g) || [];
  const polylines = [];
  let current = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let lastCp = null;
  let lastCmd = '';
  let i = 0;

  const isNum = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]);
  const nextNum = () => {
    if (!isNum()) {
      return NaN;
    }
    const val = parseFloat(tokens[i]);
    i += 1;
    return val;
  };
  const nextFlag = () => {
    if (!isNum()) {
      return null;
    }
    const tok = tokens[i];
    if (tok === '0' || tok === '1') {
      i += 1;
      return tok === '1';
    }
    if (/^[01]/.test(tok)) {
      tokens[i] = tok.slice(1);
      return tok[0] === '1';
    }
    i += 1;
    const val = parseFloat(tok);
    return Number.isFinite(val) ? val !== 0 : null;
  };

  const flush = () => {
    if (current.length >= 2) {
      polylines.push(current);
    }
    current = [];
  };

  while (i < tokens.length) {
    let cmd = tokens[i];
    if (/^[a-zA-Z]$/.test(cmd)) {
      i += 1;
    } else if (lastCmd === 'M') {
      cmd = 'L';
    } else if (lastCmd === 'm') {
      cmd = 'l';
    } else {
      cmd = lastCmd;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'Z') {
      if (current.length > 0) {
        current.push({ x: startX, y: startY });
      }
      x = startX;
      y = startY;
      flush();
      lastCp = null;
      lastCmd = cmd;
      continue;
    }

    let firstInSub = true;
    while (isNum()) {
      if (upper === 'M') {
        const nx = nextNum() + (rel ? x : 0);
        const ny = nextNum() + (rel ? y : 0);
        if (firstInSub) {
          flush();
          x = nx;
          y = ny;
          startX = x;
          startY = y;
          current = [{ x, y }];
          firstInSub = false;
        } else {
          x = nx;
          y = ny;
          current.push({ x, y });
        }
        lastCp = null;
      } else if (upper === 'L') {
        x = nextNum() + (rel ? x : 0);
        y = nextNum() + (rel ? y : 0);
        current.push({ x, y });
        lastCp = null;
      } else if (upper === 'H') {
        x = nextNum() + (rel ? x : 0);
        current.push({ x, y });
        lastCp = null;
      } else if (upper === 'V') {
        y = nextNum() + (rel ? y : 0);
        current.push({ x, y });
        lastCp = null;
      } else if (upper === 'C') {
        const x1 = nextNum() + (rel ? x : 0);
        const y1 = nextNum() + (rel ? y : 0);
        const x2 = nextNum() + (rel ? x : 0);
        const y2 = nextNum() + (rel ? y : 0);
        const x3 = nextNum() + (rel ? x : 0);
        const y3 = nextNum() + (rel ? y : 0);
        const pts = flattenCubicBezier({ x, y }, { x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 }, 18);
        current.push(...pts);
        lastCp = { x: x2, y: y2 };
        x = x3;
        y = y3;
      } else if (upper === 'S') {
        const cp1 = (lastCmd === 'C' || lastCmd === 'c' || lastCmd === 'S' || lastCmd === 's') && lastCp
          ? { x: 2 * x - lastCp.x, y: 2 * y - lastCp.y }
          : { x, y };
        const x2 = nextNum() + (rel ? x : 0);
        const y2 = nextNum() + (rel ? y : 0);
        const x3 = nextNum() + (rel ? x : 0);
        const y3 = nextNum() + (rel ? y : 0);
        const pts = flattenCubicBezier({ x, y }, cp1, { x: x2, y: y2 }, { x: x3, y: y3 }, 18);
        current.push(...pts);
        lastCp = { x: x2, y: y2 };
        x = x3;
        y = y3;
      } else if (upper === 'Q') {
        const x1 = nextNum() + (rel ? x : 0);
        const y1 = nextNum() + (rel ? y : 0);
        const x2 = nextNum() + (rel ? x : 0);
        const y2 = nextNum() + (rel ? y : 0);
        const pts = flattenQuadraticBezier({ x, y }, { x: x1, y: y1 }, { x: x2, y: y2 }, 14);
        current.push(...pts);
        lastCp = { x: x1, y: y1 };
        x = x2;
        y = y2;
      } else if (upper === 'T') {
        const cp1 = (lastCmd === 'Q' || lastCmd === 'q' || lastCmd === 'T' || lastCmd === 't') && lastCp
          ? { x: 2 * x - lastCp.x, y: 2 * y - lastCp.y }
          : { x, y };
        const x2 = nextNum() + (rel ? x : 0);
        const y2 = nextNum() + (rel ? y : 0);
        const pts = flattenQuadraticBezier({ x, y }, cp1, { x: x2, y: y2 }, 14);
        current.push(...pts);
        lastCp = cp1;
        x = x2;
        y = y2;
      } else if (upper === 'A') {
        const rx = nextNum();
        const ry = nextNum();
        const xAxisRotation = nextNum();
        const largeArcFlag = nextFlag();
        const sweepFlag = nextFlag();
        const rawX = nextNum();
        const rawY = nextNum();
        if (
          largeArcFlag === null ||
          sweepFlag === null ||
          ![rx, ry, xAxisRotation, rawX, rawY].every(Number.isFinite)
        ) {
          break;
        }
        const nx = rawX + (rel ? x : 0);
        const ny = rawY + (rel ? y : 0);
        const pts = svgArcToPolyline(x, y, rx, ry, xAxisRotation, largeArcFlag, sweepFlag, nx, ny, 32);
        current.push(...pts);
        x = nx;
        y = ny;
        lastCp = null;
      } else {
        i += 1;
      }
      lastCmd = cmd;
    }
    lastCmd = cmd;
  }

  flush();
  return polylines;
}

/**
 * Parse an SVG XML string into plotter-ready polylines (in mm, Y-up, origin at bottom-left).
 */
export function importSvgString(svgText, {
  fileName = 'imported.svg',
  targetWidthMm = null,
  simplifyTolerance = 0.05,
} = {}) {
  const svgMatch = svgText.match(/<svg\b([^>]*)>/i);
  const svgAttrs = svgMatch ? parseAttributes(svgMatch[1]) : {};

  let vbX = 0;
  let vbY = 0;
  let vbW = 100;
  let vbH = 100;
  if (svgAttrs.viewBox) {
    const parts = svgAttrs.viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => !Number.isNaN(n))) {
      [vbX, vbY, vbW, vbH] = parts;
    }
  } else {
    vbW = parseFloat(svgAttrs.width) || 100;
    vbH = parseFloat(svgAttrs.height) || 100;
  }

  const docWidthMm = targetWidthMm || parseLengthMm(svgAttrs.width, vbW * UNIT_TO_MM.px);
  const scale = vbW > 0 ? docWidthMm / vbW : 1;
  const docHeightMm = vbH * scale;

  const rawPolylines = [];
  const transformStack = [[1, 0, 0, 1, 0, 0]];
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let match;

  while ((match = tagRe.exec(svgText)) !== null) {
    const isClosing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrStr = match[3] || '';
    const selfClosing = match[4] === '/';

    if (isClosing) {
      if (tag === 'g' && transformStack.length > 1) {
        transformStack.pop();
      }
      continue;
    }

    const attrs = parseAttributes(attrStr);
    const parentMat = transformStack[transformStack.length - 1];
    const localMat = attrs.transform ? multiplyMatrix(parentMat, parseTransform(attrs.transform)) : parentMat;

    if (tag === 'g') {
      if (!selfClosing) {
        transformStack.push(localMat);
      }
      continue;
    }

    let elemPolys = [];
    if (tag === 'path' && attrs.d) {
      elemPolys = parseSvgPathData(attrs.d);
    } else if (tag === 'line') {
      elemPolys = [[
        { x: parseFloat(attrs.x1 || 0), y: parseFloat(attrs.y1 || 0) },
        { x: parseFloat(attrs.x2 || 0), y: parseFloat(attrs.y2 || 0) },
      ]];
    } else if (tag === 'polyline' && attrs.points) {
      const pts = parsePointsList(attrs.points);
      if (pts.length >= 2) {
        elemPolys = [pts];
      }
    } else if (tag === 'polygon' && attrs.points) {
      const pts = parsePointsList(attrs.points);
      if (pts.length >= 2) {
        pts.push({ ...pts[0] });
        elemPolys = [pts];
      }
    } else if (tag === 'rect') {
      const x = parseFloat(attrs.x || 0);
      const y = parseFloat(attrs.y || 0);
      const w = parseFloat(attrs.width || 0);
      const h = parseFloat(attrs.height || 0);
      if (w > 0 && h > 0) {
        elemPolys = [[
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h },
          { x, y },
        ]];
      }
    } else if (tag === 'circle') {
      const cx = parseFloat(attrs.cx || 0);
      const cy = parseFloat(attrs.cy || 0);
      const r = parseFloat(attrs.r || 0);
      if (r > 0) {
        elemPolys = [approximateEllipse(cx, cy, r, r, 48)];
      }
    } else if (tag === 'ellipse') {
      const cx = parseFloat(attrs.cx || 0);
      const cy = parseFloat(attrs.cy || 0);
      const rx = parseFloat(attrs.rx || 0);
      const ry = parseFloat(attrs.ry || 0);
      if (rx > 0 && ry > 0) {
        elemPolys = [approximateEllipse(cx, cy, rx, ry, 48)];
      }
    }

    for (const poly of elemPolys) {
      const mapped = poly.map((pt) => {
        const t = applyMatrix(pt, localMat);
        return {
          x: (t.x - vbX) * scale,
          y: docHeightMm - (t.y - vbY) * scale,
        };
      });
      const simplified = simplifyTolerance > 0 ? simplifyPolyline(mapped, simplifyTolerance) : mapped;
      if (simplified.length >= 2) {
        rawPolylines.push(simplified);
      }
    }
  }

  const bounds = computeBounds(rawPolylines);
  return {
    type: 'svg',
    name: fileName.replace(/\.svg$/i, ''),
    polylines: rawPolylines,
    bounds,
    sourceFile: {
      kind: 'svg',
      fileName,
      rawContent: svgText,
    },
  };
}
