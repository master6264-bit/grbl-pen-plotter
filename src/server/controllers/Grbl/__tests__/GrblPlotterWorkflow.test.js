import { createDefaultDocument, addObject } from 'app/plotter/drawing/DocumentModel';
import { importSvgString } from 'app/plotter/importers/SvgImporter';
import { generateGCode } from 'app/plotter/gcode/GCodeGenerator';
import { parseGCodeForPreview, validateGCode } from 'app/plotter/gcode/GCodeParser';
import { getProfileById } from 'app/plotter/profiles/ControllerProfile';
import { serializeProject, deserializeProject } from 'app/plotter/project/ProjectSerializer';
import { SIMULATED_PORT_PATH } from '../../../lib/SimulatedSerialConnection';
import GrblController from '../GrblController';

const createMockEngine = () => ({
  io: null,
  emit: jest.fn(),
  listener: {
    taskStart: jest.fn(),
    taskFinish: jest.fn(),
    taskError: jest.fn(),
    configChange: jest.fn(),
    watchDirectoryChange: jest.fn(),
  },
});

describe('End-to-End GRBL Pen Plotter Workflow (SimulatedSerialConnection + GrblController)', () => {
  test('full workflow: draw + SVG import -> G-code -> stream -> pause/resume -> complete -> fault injection -> disconnect -> project round-trip', (done) => {
    const engine = createMockEngine();
    const controller = new GrblController(engine, {
      port: SIMULATED_PORT_PATH,
      baudrate: 115200,
    });

    // 1. Create drawing document: rectangle + circle + line + vector text + SVG with arc
    let doc = createDefaultDocument({
      name: 'E2E Plot Test',
      profileId: 'grbl-28byj48-servo-z',
      plotConfig: {
        feedRate: 60000,
        rapidRate: 60000,
        optimizeOrder: true,
        mergeToleranceMm: 0.1,
        returnHome: true,
        originOffsetX: 0,
        originOffsetY: 0,
      },
    });
    doc = addObject(doc, { id: 'rect1', type: 'rect', x: 5, y: 5, width: 10, height: 8 });
    doc = addObject(doc, { id: 'circ1', type: 'circle', cx: 25, cy: 10, rx: 4 });
    doc = addObject(doc, { id: 'line1', type: 'line', x1: 5, y1: 20, x2: 20, y2: 20 });
    doc = addObject(doc, { id: 'txt1', type: 'text', text: 'OK', x: 35, y: 8, fontSize: 6 });
    const svgImported = importSvgString(
      '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="20mm" viewBox="0 0 20 20"><path d="M 2 10 A 8 8 0 0 1 18 10" /></svg>',
      { fileName: 'arc.svg', targetWidthMm: 20 }
    );
    doc = addObject(doc, { id: 'svg1', ...svgImported });

    // 2. Generate, validate, and preview G-code (fast zero-dwell profile for test speed)
    const fastProfile = {
      ...getProfileById(doc.profileId),
      penUpDwellMs: 0,
      penDownDwellMs: 0,
      defaultFeedRate: 60000,
      defaultRapidRate: 60000,
    };
    const gen = generateGCode(doc, fastProfile);
    expect(validateGCode(gen.gcode).valid).toBe(true);
    expect(gen.stats.withinBounds).toBe(true);
    const preview = parseGCodeForPreview(gen.gcode, fastProfile);
    expect(preview.segments.some((s) => s.type === 'draw')).toBe(true);
    expect(preview.segments.some((s) => s.type === 'rapid')).toBe(true);

    // 3. Project save/reopen round-trip
    const reopened = deserializeProject(serializeProject(doc));
    expect(reopened.objects).toHaveLength(5);
    expect(reopened.name).toBe('E2E Plot Test');

    // 4. Open simulated port, stream a compact job, pause/resume, inject error:20, disconnect
    const compactGcode = [
      'G21',
      'G90',
      'G0 Z5',
      'G0 X5 Y5',
      'G1 Z0 F60000',
      'G1 X15 Y5 F60000',
      'G1 X15 Y15',
      'G1 X5 Y15',
      'G1 X5 Y5',
      'G0 Z5',
      'G0 X0 Y0',
      'M2',
    ].join('\n');

    let started = false;
    let pausedOnce = false;
    let sawError20 = false;
    let finished = false;
    const timers = [];

    const finish = (err) => {
      if (finished) return;
      finished = true;
      timers.forEach((t) => clearTimeout(t));
      if (controller.queryTimer) {
        clearInterval(controller.queryTimer);
        controller.queryTimer = null;
      }
      if (err) done(err);
      else done();
    };

    const mockSocket = {
      id: 'test-socket',
      emit: (evt, ...args) => {
        if (!started && evt === 'serialport:read' && String(args[0]).includes('Grbl 1.1')) {
          started = true;
          controller.command('gcode:load', 'e2e.gcode', compactGcode, (loadErr) => {
            if (loadErr) {
              finish(loadErr);
              return;
            }
            controller.command('gcode:start');
          });
        }
        if (evt === 'serialport:read' && String(args[0]).includes('error:20')) {
          sawError20 = true;
        }
        if (evt === 'serialport:close' && sawError20) {
          finish();
        }
      },
    };
    controller.addConnection(mockSocket);

    controller.sender.on('data', () => {
      const { sent, total } = controller.sender.state;
      if (!pausedOnce && sent >= 1 && sent < total) {
        pausedOnce = true;
        controller.command('gcode:pause');
        expect(controller.workflow.state).toBe('paused');
        timers.push(setTimeout(() => controller.command('gcode:resume'), 20));
      }
    });

    controller.sender.on('end', () => {
      try {
        expect(controller.sender.state.received).toBeGreaterThan(0);
        if (!pausedOnce) {
          controller.command('gcode:pause');
          controller.command('gcode:resume');
        }
        controller.command('sim:inject-error', 20);
        controller.writeln('G0 X5 Y5');
        timers.push(setTimeout(() => {
          try {
            expect(sawError20).toBe(true);
            controller.command('reset');
            timers.push(setTimeout(() => controller.command('sim:inject-disconnect'), 30));
          } catch (e) {
            finish(e);
          }
        }, 50));
      } catch (e) {
        finish(e);
      }
    });

    controller.open((err) => {
      if (err) finish(err);
    });
  }, 15000);
});
