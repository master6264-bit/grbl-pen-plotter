/**
 * Drawing Document Model & Object Operations.
 *
 * All coordinates are in millimeters (mm) in plotter work space:
 * (0, 0) is bottom-left origin, +X is right, +Y is up.
 */

import {
  approximateEllipse,
  computeBounds,
  transformPolylines,
} from './Geometry';
import { paragraphToPolylines, textToPolylines } from './TextToPath';

let nextIdCounter = 1;
export function generateObjectId(prefix = 'obj') {
  nextIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${nextIdCounter}`;
}

export function createDefaultDocument(overrides = {}) {
  return {
    version: 1,
    name: 'Untitled Plot',
    unit: 'mm',
    workArea: { width: 200, height: 200 },
    profileId: 'grbl-28byj48-servo-z',
    plotConfig: {
      feedRate: 500,
      rapidRate: 800,
      optimizeOrder: true,
      mergeToleranceMm: 0.1,
      returnHome: true,
      originOffsetX: 0,
      originOffsetY: 0,
    },
    objects: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

/**
 * Convert any drawing object into an array of polylines (in document mm coordinates).
 */
export function objectToPolylines(obj) {
  if (!obj || obj.visible === false) {
    return [];
  }

  let basePolylines = [];

  switch (obj.type) {
    case 'line': {
      basePolylines = [[
        { x: obj.x1, y: obj.y1 },
        { x: obj.x2, y: obj.y2 },
      ]];
      break;
    }
    case 'polyline':
    case 'freehand': {
      if (obj.points && obj.points.length >= 2) {
        const pts = obj.points.map((p) => ({ x: p.x, y: p.y }));
        if (obj.closed) {
          pts.push({ x: pts[0].x, y: pts[0].y });
        }
        basePolylines = [pts];
      }
      break;
    }
    case 'rect': {
      const { x = 0, y = 0, width = 20, height = 20 } = obj;
      basePolylines = [[
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
        { x, y },
      ]];
      break;
    }
    case 'circle': {
      const { cx = 0, cy = 0, rx = 10, ry } = obj;
      basePolylines = [approximateEllipse(cx, cy, rx, ry != null ? ry : rx, 56)];
      break;
    }
    case 'text': {
      basePolylines = textToPolylines(obj.text || 'TEXT', {
        x: obj.x || 0,
        y: obj.y || 0,
        fontSize: obj.fontSize || 12,
      });
      break;
    }
    case 'paragraph': {
      basePolylines = paragraphToPolylines(obj);
      break;
    }
    case 'group':
    case 'svg':
    case 'raster': {
      basePolylines = (obj.polylines || []).map((poly) => poly.map((p) => ({ x: p.x, y: p.y })));
      break;
    }
    default:
      basePolylines = [];
  }

  if (basePolylines.length === 0) {
    return [];
  }

  const tf = obj.transform || {};
  const tx = tf.tx || 0;
  const ty = tf.ty || 0;
  const rotationDeg = tf.rotationDeg || 0;
  const sx = tf.sx != null ? tf.sx : 1;
  const sy = tf.sy != null ? tf.sy : 1;

  if (tx === 0 && ty === 0 && rotationDeg === 0 && sx === 1 && sy === 1) {
    return basePolylines;
  }

  const bounds = computeBounds(basePolylines);
  return transformPolylines(basePolylines, {
    tx,
    ty,
    rotationDeg,
    sx,
    sy,
    cx: bounds.cx,
    cy: bounds.cy,
  });
}

export function getObjectBounds(obj) {
  return computeBounds(objectToPolylines(obj));
}

export function addObject(doc, obj) {
  const newObj = {
    id: obj.id || generateObjectId(obj.type || 'obj'),
    name: obj.name || `${obj.type || 'Object'}`,
    visible: true,
    transform: { tx: 0, ty: 0, rotationDeg: 0, sx: 1, sy: 1 },
    ...obj,
  };
  return {
    ...doc,
    objects: [...doc.objects, newObj],
    updatedAt: new Date().toISOString(),
  };
}

export function updateObject(doc, id, updater) {
  return {
    ...doc,
    objects: doc.objects.map((o) => {
      if (o.id !== id) {
        return o;
      }
      return typeof updater === 'function' ? updater(o) : { ...o, ...updater };
    }),
    updatedAt: new Date().toISOString(),
  };
}

export function deleteObjects(doc, ids) {
  const idSet = new Set(ids);
  return {
    ...doc,
    objects: doc.objects.filter((o) => !idSet.has(o.id)),
    updatedAt: new Date().toISOString(),
  };
}

export function duplicateObjects(doc, ids, offsetMm = 10) {
  const idSet = new Set(ids);
  const clones = [];
  for (const obj of doc.objects) {
    if (idSet.has(obj.id)) {
      const tf = obj.transform || { tx: 0, ty: 0, rotationDeg: 0, sx: 1, sy: 1 };
      clones.push({
        ...JSON.parse(JSON.stringify(obj)),
        id: generateObjectId(obj.type || 'obj'),
        name: `${obj.name || obj.type} copy`,
        transform: {
          ...tf,
          tx: (tf.tx || 0) + offsetMm,
          ty: (tf.ty || 0) + offsetMm,
        },
      });
    }
  }
  return {
    doc: {
      ...doc,
      objects: [...doc.objects, ...clones],
      updatedAt: new Date().toISOString(),
    },
    newIds: clones.map((c) => c.id),
  };
}

export function moveObject(doc, id, dx, dy) {
  return updateObject(doc, id, (o) => {
    const tf = o.transform || { tx: 0, ty: 0, rotationDeg: 0, sx: 1, sy: 1 };
    return {
      ...o,
      transform: { ...tf, tx: (tf.tx || 0) + dx, ty: (tf.ty || 0) + dy },
    };
  });
}

export function alignObjects(doc, ids, alignment) {
  const selected = doc.objects.filter((o) => ids.includes(o.id));
  if (selected.length === 0) {
    return doc;
  }

  const targetBounds = selected.length === 1
    ? { minX: 0, minY: 0, maxX: doc.workArea.width, maxY: doc.workArea.height, cx: doc.workArea.width / 2, cy: doc.workArea.height / 2 }
    : computeBounds(selected.flatMap((o) => objectToPolylines(o)));

  let nextDoc = doc;
  for (const obj of selected) {
    const b = getObjectBounds(obj);
    let dx = 0;
    let dy = 0;
    switch (alignment) {
      case 'left': dx = targetBounds.minX - b.minX; break;
      case 'center-x': dx = targetBounds.cx - b.cx; break;
      case 'right': dx = targetBounds.maxX - b.maxX; break;
      case 'bottom': dy = targetBounds.minY - b.minY; break;
      case 'center-y': dy = targetBounds.cy - b.cy; break;
      case 'top': dy = targetBounds.maxY - b.maxY; break;
      case 'center-workspace':
        dx = doc.workArea.width / 2 - b.cx;
        dy = doc.workArea.height / 2 - b.cy;
        break;
      default: break;
    }
    if (dx !== 0 || dy !== 0) {
      nextDoc = moveObject(nextDoc, obj.id, dx, dy);
    }
  }
  return nextDoc;
}
