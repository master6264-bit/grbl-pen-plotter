import { generateGCode } from '../gcode/GCodeGenerator';
const makeDoc = (opts = {}) => ({
  name: 'test',
  profileId: 'grbl-pen-z',
  workArea: { width: 300, height: 300 },
  objects: [],
  plotConfig: {},
  ...opts,
});
import GrblSimulator from '../../../../grbl-simulator/grbl-simulator';

function runGCodeInSimulator(gcode) {
  const sim = new GrblSimulator({
    settings: {
      100: 80,
      101: 80,
      102: 80,
      130: 300,
      131: 300,
      132: 50,
    },
  });

  const trace = [];
  const lines = gcode
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith(';') && !l.startsWith('%'));

  for (const line of lines) {
    const prevZ = sim.machinePosition.z;
    const prevX = sim.machinePosition.x;
    const prevY = sim.machinePosition.y;
    const res = sim.processLine(line);
    jest.advanceTimersByTime(15000);
    trace.push({
      line,
      ok: res && (res.status === 'ok' || String(res).includes('ok')),
      from: { x: prevX, y: prevY, z: prevZ },
      to: { x: sim.machinePosition.x, y: sim.machinePosition.y, z: sim.machinePosition.z },
      penDown: sim.machinePosition.z <= 0.1,
    });
  }

  sim.destroy();
  return { sim, trace };
}

function extractDrawnSegments(trace) {
  const segments = [];
  for (const step of trace) {
    const movedXY =
      Math.hypot(step.to.x - step.from.x, step.to.y - step.from.y) > 0.001;
    if (movedXY && step.penDown) {
      segments.push({
        x1: Number(step.from.x.toFixed(3)),
        y1: Number(step.from.y.toFixed(3)),
        x2: Number(step.to.x.toFixed(3)),
        y2: Number(step.to.y.toFixed(3)),
      });
    }
  }
  return segments;
}

function countStationaryPenCycles(trace) {
  let cycles = 0;
  for (let i = 1; i < trace.length; i++) {
    const prev = trace[i - 1];
    const curr = trace[i];
    const sameXY =
      Math.hypot(curr.to.x - prev.to.x, curr.to.y - prev.to.y) < 0.001;
    if (sameXY && prev.penDown !== curr.penDown) {
      // One down->up or up->down at same XY is normal; count if it happens > 2 times consecutively at same XY
      if (i >= 2) {
        const prev2 = trace[i - 2];
        const sameXY2 =
          Math.hypot(prev.to.x - prev2.to.x, prev.to.y - prev2.to.y) < 0.001;
        if (sameXY2 && prev2.penDown !== prev.penDown) {
          cycles += 1;
        }
      }
    }
  }
  return cycles;
}

describe('Plotter End-to-End Simulator Verification', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });
  test('Single horizontal line: drawn exactly once and pen lifts on completion', () => {
    const doc = makeDoc({
      objects: [{ id: '1', type: 'line', x1: 10, y1: 10, x2: 60, y2: 10 }],
    });
    const { gcode } = generateGCode(doc);
    const { sim, trace } = runGCodeInSimulator(gcode);
    const segments = extractDrawnSegments(trace);

    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({ x1: 10, y1: 10, x2: 60, y2: 10 });
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    expect(countStationaryPenCycles(trace)).toBe(0);
  });

  test('Single vertical line: drawn exactly once and pen lifts on completion', () => {
    const doc = makeDoc({
      objects: [{ id: '1', type: 'line', x1: 20, y1: 5, x2: 20, y2: 55 }],
    });
    const { gcode } = generateGCode(doc);
    const { sim, trace } = runGCodeInSimulator(gcode);
    const segments = extractDrawnSegments(trace);

    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({ x1: 20, y1: 5, x2: 20, y2: 55 });
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
  });

  test('Diagonal line: drawn exactly once', () => {
    const doc = makeDoc({
      objects: [{ id: '1', type: 'line', x1: 5, y1: 5, x2: 45, y2: 35 }],
    });
    const { gcode } = generateGCode(doc);
    const { sim, trace } = runGCodeInSimulator(gcode);
    const segments = extractDrawnSegments(trace);

    expect(segments).toHaveLength(1);
    expect(segments[0]).toEqual({ x1: 5, y1: 5, x2: 45, y2: 35 });
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
  });

  test('Multiple separate lines: every line drawn once', () => {
    const doc = makeDoc({
      objects: [
        { id: '1', type: 'line', x1: 10, y1: 10, x2: 30, y2: 10 },
        { id: '2', type: 'line', x1: 10, y1: 30, x2: 30, y2: 30 },
        { id: '3', type: 'line', x1: 10, y1: 50, x2: 30, y2: 50 },
      ],
    });
    const { gcode } = generateGCode(doc);
    const { sim, trace } = runGCodeInSimulator(gcode);
    const segments = extractDrawnSegments(trace);

    expect(segments).toHaveLength(3);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    expect(countStationaryPenCycles(trace)).toBe(0);
  });

  test('Connected line segments: continuous movement without extra pen lifts', () => {
    const doc = makeDoc({
      objects: [
        { id: '1', type: 'line', x1: 10, y1: 10, x2: 40, y2: 10 },
        { id: '2', type: 'line', x1: 40, y1: 10, x2: 40, y2: 40 },
      ],
    });
    const { gcode } = generateGCode(doc);
    const { sim, trace } = runGCodeInSimulator(gcode);
    const segments = extractDrawnSegments(trace);

    expect(segments).toHaveLength(2);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    expect(countStationaryPenCycles(trace)).toBe(0);
  });

  test('Overlapping lines: legitimate separate strokes preserved', () => {
    const doc = makeDoc({
      objects: [
        { id: '1', type: 'line', x1: 10, y1: 10, x2: 50, y2: 10 },
        { id: '2', type: 'line', x1: 10, y1: 10, x2: 50, y2: 10 },
      ],
      plotConfig: { mergeToleranceMm: 0 },
    });
    const { gcode } = generateGCode(doc);
    const { sim, trace } = runGCodeInSimulator(gcode);
    const segments = extractDrawnSegments(trace);

    expect(segments).toHaveLength(2);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
  });

  test('Empty drawing: no unintended X/Y movement and pen remains raised', () => {
    const doc = makeDoc({ objects: [] });
    const { gcode } = generateGCode(doc);
    const { sim, trace } = runGCodeInSimulator(gcode);
    const segments = extractDrawnSegments(trace);

    expect(segments).toHaveLength(0);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
  });

  test('Repeated consecutive jobs: no stale commands or duplicate strokes', () => {
    const doc = makeDoc({
      objects: [{ id: '1', type: 'line', x1: 15, y1: 15, x2: 35, y2: 25 }],
    });
    const { gcode } = generateGCode(doc);

    const run1 = runGCodeInSimulator(gcode);
    const run2 = runGCodeInSimulator(gcode);

    expect(extractDrawnSegments(run1.trace)).toHaveLength(1);
    expect(extractDrawnSegments(run2.trace)).toHaveLength(1);
    expect(run1.sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    expect(run2.sim.machinePosition.z).toBeGreaterThanOrEqual(5);
  });
});
