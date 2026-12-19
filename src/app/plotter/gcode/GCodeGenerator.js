/**
 * G-Code Generator for GRBL 2D Pen Plotter.
 *
 * Converts DocumentModel objects into GRBL-compatible G-code using the active
 * ControllerProfile for pen-up / pen-down abstraction.
 */

import { computeBounds, distance, polylineLength } from '../drawing/Geometry';
import { objectToPolylines } from '../drawing/DocumentModel';
import { getEndGCode, getPenDownGCode, getPenUpGCode, getProfileById } from '../profiles/ControllerProfile';
import { mergeConnectedPolylines, optimizePathOrder, validateWorkAreaBounds } from './PathOptimizer';

const fmt = (n) => Number(n).toFixed(3).replace(/\.?0+$/, '') || '0';

export function generateGCode(doc, profileOverride = null) {
  const profile = profileOverride || getProfileById(doc.profileId);
  const config = doc.plotConfig || {};
  const feedRate = Math.max(10, Number(config.feedRate) || profile.defaultFeedRate || 500);
  const rapidRate = Math.max(10, Number(config.rapidRate) || profile.defaultRapidRate || 800);
  const optimizeOrder = config.optimizeOrder !== false;
  const mergeTol = config.mergeToleranceMm != null ? Number(config.mergeToleranceMm) : 0.1;
  const returnHome = config.returnHome !== false;
  const offsetX = Number(config.originOffsetX) || 0;
  const offsetY = Number(config.originOffsetY) || 0;

  // 1. Collect polylines from all visible objects
  let polylines = [];
  for (const obj of (doc.objects || [])) {
    const polys = objectToPolylines(obj);
    for (const poly of polys) {
      if (poly.length >= 2) {
        polylines.push(poly.map((p) => ({ x: p.x + offsetX, y: p.y + offsetY })));
      }
    }
  }

  // 2. Merge & optimize path order
  if (mergeTol > 0 && polylines.length > 1) {
    polylines = mergeConnectedPolylines(polylines, mergeTol);
  }
  if (optimizeOrder && polylines.length > 1) {
    polylines = optimizePathOrder(polylines, { x: 0, y: 0 });
  }

  const boundsCheck = validateWorkAreaBounds(polylines, doc.workArea || profile.workArea);
  const bounds = computeBounds(polylines);

  // 3. Emit G-code
  const lines = [
    `; GRBL Pen Plotter G-Code`,
    `; Project: ${doc.name || 'Untitled'}`,
    `; Profile: ${profile.name} (${profile.id})`,
    `; Pen Mode: ${profile.penMode} | Up: ${profile.penUpCommand} | Down: ${profile.penDownCommand}`,
    `; Work Area: ${(doc.workArea || profile.workArea).width} x ${(doc.workArea || profile.workArea).height} mm`,
    'G21 ; Millimeters',
    'G90 ; Absolute positioning',
    ...getPenUpGCode(profile),
  ];

  let cursor = { x: 0, y: 0 };
  let drawDistanceMm = 0;
  let rapidDistanceMm = 0;
  let penLifts = 0;
  let dwellSec = (profile.penUpDwellMs || 0) / 1000;

  for (const poly of polylines) {
    const start = poly[0];
    rapidDistanceMm += distance(cursor, start);
    lines.push(`G0 X${fmt(start.x)} Y${fmt(start.y)}`);
    lines.push(...getPenDownGCode(profile));
    dwellSec += (profile.penDownDwellMs || 0) / 1000;

    for (let i = 1; i < poly.length; i++) {
      const pt = poly[i];
      drawDistanceMm += distance(poly[i - 1], pt);
      const fSuffix = i === 1 ? ` F${fmt(feedRate)}` : '';
      lines.push(`G1 X${fmt(pt.x)} Y${fmt(pt.y)}${fSuffix}`);
    }

    lines.push(...getPenUpGCode(profile));
    dwellSec += (profile.penUpDwellMs || 0) / 1000;
    penLifts += 1;
    cursor = poly[poly.length - 1];
  }

  if (returnHome) {
    rapidDistanceMm += distance(cursor, { x: 0, y: 0 });
  }
  lines.push(...getEndGCode(profile, { returnHome }));

  const drawTimeSec = (drawDistanceMm / feedRate) * 60;
  const rapidTimeSec = (rapidDistanceMm / rapidRate) * 60;
  const estimatedDurationSec = drawTimeSec + rapidTimeSec + dwellSec;

  return {
    gcode: lines.join('\n'),
    lines,
    polylines,
    stats: {
      pathCount: polylines.length,
      penLifts,
      drawDistanceMm,
      rapidDistanceMm,
      totalDistanceMm: drawDistanceMm + rapidDistanceMm,
      estimatedDurationSec,
      bounds,
      withinBounds: boundsCheck.withinBounds,
      outOfBoundsPoints: boundsCheck.outOfBoundsPoints,
      lineCount: lines.length,
    },
  };
}
