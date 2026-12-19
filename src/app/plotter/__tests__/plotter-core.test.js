/* eslint-env jest */
import {
  createDefaultDocument,
  addObject,
  duplicateObjects,
  alignObjects,
  moveObject,
  objectToPolylines,
} from 'app/plotter/drawing/DocumentModel';
import { CommandHistory } from 'app/plotter/drawing/CommandHistory';
import { textToPolylines } from 'app/plotter/drawing/TextToPath';
import { importSvgString } from 'app/plotter/importers/SvgImporter';
import { traceRasterImageData } from 'app/plotter/importers/RasterTracer';
import { optimizePathOrder, mergeConnectedPolylines } from 'app/plotter/gcode/PathOptimizer';
import { generateGCode } from 'app/plotter/gcode/GCodeGenerator';
import { parseGCodeForPreview, validateGCode } from 'app/plotter/gcode/GCodeParser';
import { getProfileById } from 'app/plotter/profiles/ControllerProfile';
import {
  serializeProject,
  deserializeProject,
  exportDocumentToSvg,
  exportLogsToCsv,
} from 'app/plotter/project/ProjectSerializer';

describe('Plotter Core Modules', () => {
  test('DocumentModel: add, move, duplicate, align, undo/redo', () => {
    let doc = createDefaultDocument({ workArea: { width: 200, height: 200 } });
    const history = new CommandHistory(doc);

    doc = addObject(doc, { id: 'r1', type: 'rect', x: 10, y: 10, width: 20, height: 10 });
    history.push(doc);
    expect(doc.objects).toHaveLength(1);
    expect(objectToPolylines(doc.objects[0])[0]).toHaveLength(5);

    doc = moveObject(doc, 'r1', 5, 10);
    history.push(doc);
    expect(doc.objects[0].transform.tx).toBe(5);
    expect(doc.objects[0].transform.ty).toBe(10);

    const dup = duplicateObjects(doc, ['r1'], 15);
    doc = dup.doc;
    history.push(doc);
    expect(doc.objects).toHaveLength(2);

    doc = alignObjects(doc, ['r1'], 'center-workspace');
    const polys = objectToPolylines(doc.objects[0]);
    const xs = polys[0].map((p) => p.x);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    expect(cx).toBeCloseTo(100, 2);

    const undone = history.undo();
    expect(undone.objects).toHaveLength(1);
    const redone = history.redo();
    expect(redone.objects).toHaveLength(2);
  });

  test('TextToPath: converts text into single-line stroke polylines', () => {
    const polys = textToPolylines('AB-12', { x: 10, y: 20, fontSize: 12 });
    expect(polys.length).toBeGreaterThan(4);
    expect(polys[0][0].x).toBeGreaterThanOrEqual(10);
  });

  test('SvgImporter: parses paths, rects, circles, transforms and preserves source', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">
      <g transform="translate(10, 10)">
        <rect x="0" y="0" width="20" height="20" />
        <path d="M 30 30 L 50 30 C 60 30 60 50 50 50 Z" />
      </g>
      <circle cx="80" cy="80" r="10" />
    </svg>`;
    const imported = importSvgString(svg, { fileName: 'test.svg', targetWidthMm: 100 });
    expect(imported.polylines.length).toBeGreaterThanOrEqual(3);
    expect(imported.sourceFile.kind).toBe('svg');
    expect(imported.sourceFile.rawContent).toBe(svg);
  });

  test('RasterTracer: extracts vector contours from thresholded RGBA image', () => {
    // 10x10 white image with a 4x4 black square in the middle
    const width = 10;
    const height = 10;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const isBlack = x >= 3 && x <= 6 && y >= 3 && y <= 6;
        const v = isBlack ? 0 : 255;
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }
    const traced = traceRasterImageData({ width, height, data }, {
      fileName: 'square.png',
      threshold: 128,
      targetWidthMm: 50,
      simplifyToleranceMm: 0.1,
    });
    expect(traced.polylines.length).toBeGreaterThanOrEqual(1);
    expect(traced.sourceFile.kind).toBe('raster');
  });

  test('PathOptimizer: reduces rapid travel distance and merges connected paths', () => {
    const connected = mergeConnectedPolylines([
      [{ x: 0, y: 0 }, { x: 10, y: 0 }],
      [{ x: 10, y: 0 }, { x: 10, y: 10 }],
    ], 0.05);
    expect(connected).toHaveLength(1);
    expect(connected[0]).toHaveLength(3);

    const ordered = optimizePathOrder([
      [{ x: 100, y: 100 }, { x: 110, y: 100 }],
      [{ x: 2, y: 2 }, { x: 12, y: 2 }],
    ], { x: 0, y: 0 });
    expect(ordered[0][0].x).toBe(2);
  });

  test('GCodeGenerator & GCodeParser: generates valid GRBL G-code with Z-servo and PWM profiles', () => {
    let doc = createDefaultDocument({ profileId: 'grbl-28byj48-servo-z' });
    doc = addObject(doc, { type: 'rect', x: 10, y: 10, width: 30, height: 20 });

    const zResult = generateGCode(doc, getProfileById('grbl-28byj48-servo-z'));
    expect(zResult.gcode).toContain('G21');
    expect(zResult.gcode).toContain('G0 Z5');
    expect(zResult.gcode).toContain('G1 Z0 F300');
    expect(zResult.stats.withinBounds).toBe(true);
    expect(zResult.stats.drawDistanceMm).toBeCloseTo(100, 1);

    const preview = parseGCodeForPreview(zResult.gcode, 'grbl-28byj48-servo-z');
    expect(preview.segments.some((s) => s.type === 'draw')).toBe(true);
    expect(preview.segments.some((s) => s.type === 'rapid')).toBe(true);
    expect(preview.totalDurationSec).toBeGreaterThan(0);

    const pwmResult = generateGCode(doc, getProfileById('grbl-servo-pwm'));
    expect(pwmResult.gcode).toContain('M3 S30');
    expect(pwmResult.gcode).toContain('M3 S90');
    expect(pwmResult.gcode).toContain('M5');
  });

  test('ProjectSerializer: round-trips project, exports SVG and CSV logs', () => {
    let doc = createDefaultDocument({ name: 'Calibration Test' });
    doc = addObject(doc, { type: 'circle', cx: 50, cy: 50, rx: 15 });

    const json = serializeProject(doc);
    const restored = deserializeProject(json);
    expect(restored.name).toBe('Calibration Test');
    expect(restored.objects).toHaveLength(1);

    const svg = exportDocumentToSvg(doc);
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path');

    const csv = exportLogsToCsv([
      { timestamp: '2026-12-19T00:00:00Z', direction: 'TX', message: 'G0 X10 Y10' },
    ]);
    expect(csv).toContain('timestamp,direction,message');
    expect(csv).toContain('G0 X10 Y10');
  });

  test('SvgImporter: parses compressed SVG elliptical arc flags without NaN coordinates', () => {
    const svgWithSpace = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 40 40"><path d="M 5 20 A 15 10 0 01 35 20" /></svg>';
    const svgCompact = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="40mm" viewBox="0 0 40 40"><path d="M 5 20 A 15 10 0 0135 20" /></svg>';

    for (const svg of [svgWithSpace, svgCompact]) {
      const imported = importSvgString(svg, { fileName: 'compressed-arc.svg', targetWidthMm: 40 });
      expect(imported.polylines.length).toBeGreaterThanOrEqual(1);
      for (const poly of imported.polylines) {
        expect(poly.length).toBeGreaterThan(2);
        for (const pt of poly) {
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
        }
      }
    }
  });

  test('GCodeParser.validateGCode: rejects NaN coordinates', () => {
    const validation = validateGCode('G21\nG1 XNaN YNaN');
    expect(validation.valid).toBe(false);
  });
});
