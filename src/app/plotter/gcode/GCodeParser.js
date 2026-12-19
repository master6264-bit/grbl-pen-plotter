/**
 * G-Code Parser for Plot Preview & Step-by-Step Playback.
 *
 * Parses G-code text into typed motion segments (rapid, draw, penUp, penDown)
 * with cumulative timestamps so the previewer can scrub, animate, and show
 * direction indicators and current machine position.
 */

import { distance, computeBounds } from '../drawing/Geometry';
import { PEN_MODES, getProfileById } from '../profiles/ControllerProfile';

export function parseGCodeForPreview(gcodeText, profileOrId = null) {
  const profile = typeof profileOrId === 'string'
    ? getProfileById(profileOrId)
    : (profileOrId || getProfileById('grbl-28byj48-servo-z'));

  const lines = String(gcodeText || '').split(/\r?\n/);
  const segments = [];
  const drawPoints = [];

  let x = 0;
  let y = 0;
  let z = profile.penUpZ != null ? profile.penUpZ : 5;
  let isAbsolute = true;
  let unitScale = 1; // 1 = mm, 25.4 = inch
  let feedRate = profile.defaultFeedRate || 500;
  const rapidRate = profile.defaultRapidRate || 800;
  let penDown = false;
  let currentTimeSec = 0;
  let drawDistanceMm = 0;
  let rapidDistanceMm = 0;
  let penLifts = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const raw = lines[lineIndex].replace(/;.*$/, '').replace(/\(.*?\)/g, '').trim();
    if (!raw) continue;

    const words = raw.match(/[A-Z][+-]?(?:\d+\.?\d*|\.\d+)/gi) || [];
    const params = {};
    let gCode = null;
    let mCode = null;

    for (const w of words) {
      const letter = w[0].toUpperCase();
      const val = parseFloat(w.slice(1));
      if (letter === 'G') {
        if (val === 20) unitScale = 25.4;
        else if (val === 21) unitScale = 1;
        else if (val === 90) isAbsolute = true;
        else if (val === 91) isAbsolute = false;
        else gCode = val;
      } else if (letter === 'M') {
        mCode = val;
      } else {
        params[letter] = val;
      }
    }

    if (params.F != null && params.F > 0) {
      feedRate = params.F * unitScale;
    }

    // Handle dwell G4 P<sec>
    if (gCode === 4 && params.P != null) {
      currentTimeSec += params.P;
      continue;
    }

    // Handle M3/M5 servo PWM pen state
    if (mCode === 3 && profile.penMode === PEN_MODES.SERVO_PWM && params.S != null) {
      const downS = profile.penDownS != null ? profile.penDownS : 90;
      const upS = profile.penUpS != null ? profile.penUpS : 30;
      const nextDown = Math.abs(params.S - downS) <= Math.abs(params.S - upS);
      if (nextDown !== penDown) {
        penDown = nextDown;
        if (!penDown) penLifts += 1;
        segments.push({
          lineIndex,
          type: penDown ? 'penDown' : 'penUp',
          from: { x, y, z },
          to: { x, y, z },
          startTimeSec: currentTimeSec,
          endTimeSec: currentTimeSec,
        });
      }
      continue;
    }
    if (mCode === 5) {
      if (penDown) {
        penDown = false;
        penLifts += 1;
        segments.push({
          lineIndex,
          type: 'penUp',
          from: { x, y, z },
          to: { x, y, z },
          startTimeSec: currentTimeSec,
          endTimeSec: currentTimeSec,
        });
      }
      continue;
    }

    const hasMotion = params.X != null || params.Y != null || params.Z != null;
    if (!hasMotion) continue;

    const nx = params.X != null ? (isAbsolute ? params.X * unitScale : x + params.X * unitScale) : x;
    const ny = params.Y != null ? (isAbsolute ? params.Y * unitScale : y + params.Y * unitScale) : y;
    const nz = params.Z != null ? (isAbsolute ? params.Z * unitScale : z + params.Z * unitScale) : z;

    // Z-axis pen state transition
    if (params.Z != null && profile.penMode !== PEN_MODES.SERVO_PWM) {
      const nextDown = nz <= (profile.penDownZ != null ? profile.penDownZ + 0.05 : 0.05);
      if (nextDown !== penDown) {
        penDown = nextDown;
        if (!penDown) penLifts += 1;
        segments.push({
          lineIndex,
          type: penDown ? 'penDown' : 'penUp',
          from: { x, y, z },
          to: { x: nx, y: ny, z: nz },
          startTimeSec: currentTimeSec,
          endTimeSec: currentTimeSec,
        });
      }
    }

    const xyDist = distance({ x, y }, { x: nx, y: ny });
    if (xyDist > 1e-6) {
      const isRapid = gCode === 0 || !penDown;
      const rate = isRapid ? rapidRate : feedRate;
      const dt = (xyDist / Math.max(1, rate)) * 60;
      const seg = {
        lineIndex,
        type: isRapid ? 'rapid' : 'draw',
        from: { x, y, z },
        to: { x: nx, y: ny, z: nz },
        feedRate: rate,
        distanceMm: xyDist,
        startTimeSec: currentTimeSec,
        endTimeSec: currentTimeSec + dt,
      };
      segments.push(seg);
      currentTimeSec += dt;

      if (isRapid) {
        rapidDistanceMm += xyDist;
      } else {
        drawDistanceMm += xyDist;
        drawPoints.push([{ x, y }, { x: nx, y: ny }]);
      }
    }

    x = nx;
    y = ny;
    z = nz;
  }

  return {
    segments,
    bounds: computeBounds(drawPoints),
    totalDurationSec: currentTimeSec,
    stats: {
      drawDistanceMm,
      rapidDistanceMm,
      penLifts,
      segmentCount: segments.length,
    },
  };
}
