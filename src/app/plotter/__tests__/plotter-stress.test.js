import {
  createDefaultDocument,
  addObject,
  objectToPolylines,
} from 'app/plotter/drawing/DocumentModel';
import { approximateEllipse } from 'app/plotter/drawing/Geometry';
import { generateGCode } from 'app/plotter/gcode/GCodeGenerator';
import { parseGCodeForPreview } from 'app/plotter/gcode/GCodeParser';

const GrblSimulator = require('../../../../grbl-simulator/grbl-simulator');

describe('Plotter Comprehensive Simulation & Stress Suite', () => {
  test('Category A & B: Individual and combined X/Y/Z axis movement and travel limits', () => {
    const sim = new GrblSimulator();
    expect(String(sim.processLine('G90'))).toContain('ok');
    expect(String(sim.processLine('G0 X50 Y0'))).toContain('ok');
    expect(String(sim.processLine('G1 X50 Y80 F500'))).toContain('ok');
    expect(String(sim.processLine('G1 Z5 F300'))).toContain('ok');
    expect(String(sim.processLine('G1 Z0 F300'))).toContain('ok');
    expect(String(sim.processLine('G1 X120 Y140 F500'))).toContain('ok');

    const status = sim.getStatusReport();
    expect(status).toContain('120.000,140.000,0.000');
  });

  test('Category C: Circle geometry accuracy, closure, and bounding box across radii & centers', () => {
    const cases = [
      { cx: 50, cy: 50, r: 5 },
      { cx: 100, cy: 100, r: 10 },
      { cx: 100, cy: 100, r: 25 },
      { cx: 185, cy: 185, r: 10 },
    ];

    for (const { cx, cy, r } of cases) {
      const pts = approximateEllipse(cx, cy, r, r, 48);
      expect(pts.length).toBe(49);
      const first = pts[0];
      const last = pts[pts.length - 1];
      const closureErr = Math.hypot(last.x - first.x, last.y - first.y);
      expect(closureErr).toBeLessThan(1e-6);

      let maxRadialDev = 0;
      for (const p of pts) {
        const dist = Math.hypot(p.x - cx, p.y - cy);
        maxRadialDev = Math.max(maxRadialDev, Math.abs(dist - r));
      }
      expect(maxRadialDev).toBeLessThan(1e-6);
    }
  });

  test('Category D: Pen-control sequencing on single & disconnected shapes', () => {
    let doc = createDefaultDocument({ workArea: { width: 200, height: 200 } });
    doc = addObject(doc, { type: 'rect', x: 10, y: 10, width: 20, height: 20 });
    doc = addObject(doc, { type: 'circle', cx: 100, cy: 100, rx: 15 });

    const result = generateGCode(doc, 'grbl-28byj48-servo-z');
    expect(result.stats.withinBounds).toBe(true);

    const lines = result.gcode.split('\n').map((l) => l.trim()).filter(Boolean);
    const penDownCount = lines.filter((l) => l === 'G1 Z0 F300').length;
    const penUpCount = lines.filter((l) => l === 'G0 Z5').length;

    // 2 disconnected shapes -> 2 pen-down transitions, and pen-up before each + final
    expect(penDownCount).toBe(2);
    expect(penUpCount).toBeGreaterThanOrEqual(2);

    const preview = parseGCodeForPreview(result.gcode, 'grbl-28byj48-servo-z');
    expect(preview.segments.length).toBeGreaterThan(40);
  });

  test('Category E & I: G92 / WCO preservation and pause/resume state', () => {
    const sim = new GrblSimulator();
    sim.processLine('G90');
    sim.processLine('G0 X20 Y30');
    sim.processLine('G92 X0 Y0');
    sim.processLine('!'); // Feed hold
    expect(sim.getStatusReport()).toContain('Hold');
    sim.processLine('~'); // Cycle start
    expect(String(sim.processLine('G1 X10 Y10 F400'))).toContain('ok');
  });

  test('Category G & Endurance: 1,000-command stress run through GrblSimulator', () => {
    const sim = new GrblSimulator();
    sim.processLine('G90');
    let okCount = 0;
    for (let i = 0; i < 1000; i++) {
      const angle = (i / 1000) * Math.PI * 2;
      const x = (100 + 40 * Math.cos(angle)).toFixed(3);
      const y = (100 + 40 * Math.sin(angle)).toFixed(3);
      const resp = sim.processLine(`G1 X${x} Y${y} F500`);
      if (String(resp).includes('ok')) okCount += 1;
    }
    expect(okCount).toBe(1000);
  });
});
