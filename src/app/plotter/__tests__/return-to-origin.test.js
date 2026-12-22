import {
  buildPenUpReturnCommands,
  buildResumeRepositionCommands,
  isAtOrigin,
} from '../gcode/ReturnToOrigin';
import GrblSimulator from '../../../../grbl-simulator/grbl-simulator';

function createSim() {
  return new GrblSimulator({
    settings: {
      100: 80,
      101: 80,
      102: 80,
      130: 300,
      131: 300,
      132: 50,
    },
  });
}

function runCommands(sim, cmds) {
  for (const cmd of cmds) {
    sim.processLine(cmd);
    jest.advanceTimersByTime(15000);
  }
}

describe('Return-to-Origin on Pause and Stop', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('Pause during X-axis movement lifts pen and returns to (0, 0)', () => {
    const sim = createSim();
    runCommands(sim, ['G21', 'G90', 'G1 Z0 F300', 'G1 X45 Y0 F500']);
    expect(sim.machinePosition.x).toBeCloseTo(45, 2);
    expect(sim.machinePosition.z).toBeCloseTo(0, 2);

    const returnCmds = buildPenUpReturnCommands('grbl-pen-z');
    runCommands(sim, returnCmds);

    expect(isAtOrigin(sim.machinePosition)).toBe(true);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    sim.destroy();
  });

  test('Pause during Y-axis movement lifts pen and returns to (0, 0)', () => {
    const sim = createSim();
    runCommands(sim, ['G21', 'G90', 'G1 Z0 F300', 'G1 X0 Y60 F500']);
    const returnCmds = buildPenUpReturnCommands('grbl-pen-z');
    runCommands(sim, returnCmds);

    expect(isAtOrigin(sim.machinePosition)).toBe(true);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    sim.destroy();
  });

  test('Pause during diagonal movement lifts pen and returns to (0, 0)', () => {
    const sim = createSim();
    runCommands(sim, ['G21', 'G90', 'G1 Z0 F300', 'G1 X30 Y40 F500']);
    const returnCmds = buildPenUpReturnCommands('grbl-pen-z');
    runCommands(sim, returnCmds);

    expect(isAtOrigin(sim.machinePosition)).toBe(true);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    sim.destroy();
  });

  test('Pause while pen is already UP keeps pen UP and returns to (0, 0)', () => {
    const sim = createSim();
    runCommands(sim, ['G21', 'G90', 'G0 Z5', 'G0 X25 Y25']);
    const returnCmds = buildPenUpReturnCommands('grbl-pen-z');
    runCommands(sim, returnCmds);

    expect(isAtOrigin(sim.machinePosition)).toBe(true);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    sim.destroy();
  });

  test('Pause followed by Resume restores exact paused X/Y position and pen-down state', () => {
    const sim = createSim();
    runCommands(sim, ['G21', 'G90', 'G1 Z0 F300', 'G1 X35 Y20 F500']);
    const pausedMPos = { ...sim.machinePosition };

    runCommands(sim, buildPenUpReturnCommands('grbl-pen-z'));
    expect(isAtOrigin(sim.machinePosition)).toBe(true);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);

    const resumeCmds = buildResumeRepositionCommands(pausedMPos, 'grbl-pen-z');
    runCommands(sim, resumeCmds);

    expect(sim.machinePosition.x).toBeCloseTo(35, 2);
    expect(sim.machinePosition.y).toBeCloseTo(20, 2);
    expect(sim.machinePosition.z).toBeCloseTo(0, 2);
    sim.destroy();
  });

  test('Stop during drawing lifts pen and returns to (0, 0)', () => {
    const sim = createSim();
    runCommands(sim, ['G21', 'G90', 'G1 Z0 F300', 'G1 X50 Y50 F500']);
    runCommands(sim, buildPenUpReturnCommands('grbl-pen-z'));

    expect(isAtOrigin(sim.machinePosition)).toBe(true);
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    sim.destroy();
  });
});
