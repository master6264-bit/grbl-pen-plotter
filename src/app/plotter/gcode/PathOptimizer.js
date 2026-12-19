/**
 * Path Optimization & Work-Area Validation for 2D Pen Plotter.
 */

import { distance } from '../drawing/Geometry';

/**
 * Merge polylines whose endpoints meet within `toleranceMm`.
 */
export function mergeConnectedPolylines(polylines, toleranceMm = 0.1) {
  if (!polylines || polylines.length === 0) {
    return [];
  }
  const remaining = polylines.filter((p) => p && p.length >= 2).map((p) => p.slice());
  const merged = [];

  while (remaining.length > 0) {
    let current = remaining.shift();
    let changed = true;

    while (changed) {
      changed = false;
      const tail = current[current.length - 1];
      for (let i = 0; i < remaining.length; i++) {
        const candidate = remaining[i];
        const candStart = candidate[0];
        const candEnd = candidate[candidate.length - 1];
        if (distance(tail, candStart) <= toleranceMm) {
          current = current.concat(candidate.slice(1));
          remaining.splice(i, 1);
          changed = true;
          break;
        }
        if (distance(tail, candEnd) <= toleranceMm) {
          current = current.concat(candidate.slice(0, -1).reverse());
          remaining.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    merged.push(current);
  }

  return merged;
}

/**
 * Nearest-neighbor greedy ordering with path reversal to minimize pen-up rapid travel.
 */
export function optimizePathOrder(polylines, startPoint = { x: 0, y: 0 }) {
  if (!polylines || polylines.length <= 1) {
    return (polylines || []).slice();
  }

  const remaining = polylines.map((p) => p.slice());
  const ordered = [];
  let cursor = { ...startPoint };

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    let reverse = false;

    for (let i = 0; i < remaining.length; i++) {
      const poly = remaining[i];
      const dStart = distance(cursor, poly[0]);
      if (dStart < bestDist) {
        bestDist = dStart;
        bestIdx = i;
        reverse = false;
      }
      const dEnd = distance(cursor, poly[poly.length - 1]);
      if (dEnd < bestDist) {
        bestDist = dEnd;
        bestIdx = i;
        reverse = true;
      }
    }

    let chosen = remaining.splice(bestIdx, 1)[0];
    if (reverse) {
      chosen = chosen.slice().reverse();
    }
    ordered.push(chosen);
    cursor = chosen[chosen.length - 1];
  }

  return ordered;
}

/**
 * Check how many points fall outside [0..workArea.width] x [0..workArea.height].
 */
export function validateWorkAreaBounds(polylines, workArea) {
  let outOfBoundsPoints = 0;
  let totalPoints = 0;
  for (const poly of polylines) {
    for (const pt of poly) {
      totalPoints += 1;
      if (pt.x < -0.001 || pt.y < -0.001 || pt.x > workArea.width + 0.001 || pt.y > workArea.height + 0.001) {
        outOfBoundsPoints += 1;
      }
    }
  }
  return {
    withinBounds: outOfBoundsPoints === 0,
    outOfBoundsPoints,
    totalPoints,
  };
}
