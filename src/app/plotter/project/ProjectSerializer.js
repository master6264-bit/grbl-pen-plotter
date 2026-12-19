/**
 * Project Storage, Autosave, Recent Projects, and Export Utilities.
 *
 * Documented Project Format: GRBL Pen Plotter Project v1 (.gpp.json)
 * Preserves drawing objects, original imported SVG/raster source files,
 * controller profile selection, and plotting configuration.
 */

import { createDefaultDocument, objectToPolylines } from '../drawing/DocumentModel';

export const PROJECT_FORMAT = 'grbl-pen-plotter-project';
export const PROJECT_FORMAT_VERSION = 1;

const AUTOSAVE_KEY = 'gpp:autosave:v1';
const RECENT_KEY = 'gpp:recent:v1';

export function serializeProject(doc) {
  return JSON.stringify({
    format: PROJECT_FORMAT,
    formatVersion: PROJECT_FORMAT_VERSION,
    savedAt: new Date().toISOString(),
    document: doc,
  }, null, 2);
}

export function deserializeProject(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid project file: expected JSON object');
  }
  const rawDoc = parsed.format === PROJECT_FORMAT ? parsed.document : parsed;
  if (!rawDoc || !Array.isArray(rawDoc.objects)) {
    throw new Error('Invalid project file: missing document objects array');
  }
  return createDefaultDocument(rawDoc);
}

export function exportDocumentToSvg(doc) {
  const width = (doc.workArea && doc.workArea.width) || 200;
  const height = (doc.workArea && doc.workArea.height) || 200;
  const paths = [];

  for (const obj of (doc.objects || [])) {
    const polylines = objectToPolylines(obj);
    for (const poly of polylines) {
      if (poly.length < 2) {
        continue;
      }
      const d = poly
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(3)} ${(height - pt.y).toFixed(3)}`)
        .join(' ');
      paths.push(`  <path d="${d}" fill="none" stroke="#111111" stroke-width="0.35" />`);
    }
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`,
    ...paths,
    '</svg>',
  ].join('\n');
}

export function exportLogsToCsv(logs) {
  const header = 'timestamp,direction,message';
  const escape = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
  const rows = (logs || []).map((entry) => [
    escape(entry.timestamp),
    escape(entry.direction),
    escape(entry.message),
  ].join(','));
  return [header, ...rows].join('\n');
}

export function saveAutosave(doc) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AUTOSAVE_KEY, serializeProject(doc));
    }
  } catch (err) {
    // Ignore quota errors
  }
}

export function loadAutosave() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(AUTOSAVE_KEY);
      if (raw) {
        return deserializeProject(raw);
      }
    }
  } catch (err) {
    return null;
  }
  return null;
}

export function recordRecentProject(doc) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = getRecentProjects();
      const entry = {
        name: doc.name || 'Untitled Plot',
        updatedAt: doc.updatedAt || new Date().toISOString(),
        objectCount: (doc.objects || []).length,
        snapshot: serializeProject(doc),
      };
      const filtered = existing.filter((r) => r.name !== entry.name);
      const next = [entry, ...filtered].slice(0, 8);
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      return next;
    }
  } catch (err) {
    // Ignore storage errors
  }
  return [];
}

export function getRecentProjects() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(RECENT_KEY);
      return raw ? JSON.parse(raw) : [];
    }
  } catch (err) {
    return [];
  }
  return [];
}
