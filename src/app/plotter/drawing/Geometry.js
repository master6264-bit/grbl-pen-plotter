/**
 * 2D Geometry & Vector Math Utilities for Pen Plotter Workspace.
 */

export function distance(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

export function polylineLength(points) {
  if (!points || points.length < 2) {
    return 0;
  }
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distance(points[i - 1], points[i]);
  }
  return total;
}

export function computeBounds(polylines) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasPoints = false;

  for (const poly of polylines) {
    for (const pt of poly) {
      hasPoints = true;
      if (pt.x < minX) {
        minX = pt.x;
      }
      if (pt.y < minY) {
        minY = pt.y;
      }
      if (pt.x > maxX) {
        maxX = pt.x;
      }
      if (pt.y > maxY) {
        maxY = pt.y;
      }
    }
  }

  if (!hasPoints) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function transformPoint(pt, { tx = 0, ty = 0, rotationDeg = 0, sx = 1, sy = 1, cx = 0, cy = 0 }) {
  const dx = (pt.x - cx) * sx;
  const dy = (pt.y - cy) * sy;
  if (rotationDeg === 0) {
    return { x: cx + dx + tx, y: cy + dy + ty };
  }
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + (dx * cos - dy * sin) + tx,
    y: cy + (dx * sin + dy * cos) + ty,
  };
}

export function transformPolylines(polylines, transform) {
  return polylines.map((poly) => poly.map((pt) => transformPoint(pt, transform)));
}

/**
 * Ramer-Douglas-Peucker polyline simplification.
 */
function perpendicularDistance(pt, lineStart, lineEnd) {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const mag = Math.hypot(dx, dy);
  if (mag < 1e-9) {
    return distance(pt, lineStart);
  }
  return Math.abs(dy * pt.x - dx * pt.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x) / mag;
}

export function simplifyPolyline(points, tolerance = 0.25) {
  if (!points || points.length <= 2) {
    return points ? points.slice() : [];
  }

  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;

  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > tolerance) {
    const left = simplifyPolyline(points.slice(0, index + 1), tolerance);
    const right = simplifyPolyline(points.slice(index), tolerance);
    return left.slice(0, left.length - 1).concat(right);
  }

  return [points[0], points[end]];
}

/**
 * Flatten a quadratic Bezier curve into polyline points.
 */
export function flattenQuadraticBezier(p0, p1, p2, segments = 16) {
  const pts = [];
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  return pts;
}

/**
 * Flatten a cubic Bezier curve into polyline points.
 */
export function flattenCubicBezier(p0, p1, p2, p3, segments = 20) {
  const pts = [];
  for (let i = 1; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    pts.push({
      x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
      y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
    });
  }
  return pts;
}

/**
 * Approximate an ellipse/circle as a closed polyline.
 */
export function approximateEllipse(cx, cy, rx, ry, segments = 48) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    pts.push({
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
    });
  }
  return pts;
}

/**
 * Distance from point p to segment ab.
 */
export function pointToSegmentDistance(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return distance(p, a);
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

export function pointNearPolylines(pt, polylines, threshold = 3) {
  for (const poly of polylines) {
    for (let i = 1; i < poly.length; i++) {
      if (pointToSegmentDistance(pt, poly[i - 1], poly[i]) <= threshold) {
        return true;
      }
    }
  }
  return false;
}
