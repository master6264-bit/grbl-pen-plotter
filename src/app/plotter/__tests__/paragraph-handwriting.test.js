import { paragraphToPolylines } from '../drawing/TextToPath';
import { HANDWRITING_PRESETS } from '../drawing/HandwritingFonts';
import { generateGCode } from '../gcode/GCodeGenerator';
import GrblSimulator from '../../../../grbl-simulator/grbl-simulator';

describe('Paragraph Tool & Handwriting Generation System', () => {
  test('Empty text produces no polylines', () => {
    expect(paragraphToPolylines({ text: '' })).toEqual([]);
    expect(paragraphToPolylines({ text: '   \n  ' })).toEqual([]);
  });

  test('Multi-paragraph text wraps and preserves paragraph breaks', () => {
    const polys = paragraphToPolylines({
      text: 'Dear Sir,\n\nI am pleased to present our robotics project. We designed this machine to make everyday tasks easier.',
      x: 10,
      y: 200,
      maxWidth: 100,
      fontSize: 8,
    });
    expect(polys.length).toBeGreaterThan(20);
    const minY = Math.min(...polys.flat().map((p) => p.y));
    expect(minY).toBeLessThan(200);
  });

  test('All handwriting presets produce valid single-stroke polylines', () => {
    for (const preset of HANDWRITING_PRESETS) {
      const polys = paragraphToPolylines({
        text: preset.sample,
        preset: preset.id,
        x: 10,
        y: 100,
      });
      expect(polys.length).toBeGreaterThan(5);
    }
  });

  test('Paragraph generates valid G-code and executes in GrblSimulator with pen up at end', () => {
    const doc = {
      name: 'letter',
      profileId: 'grbl-pen-z',
      workArea: { width: 300, height: 300 },
      objects: [
        {
          id: 'p1',
          type: 'paragraph',
          text: 'Hello World',
          preset: 'natural',
          x: 10,
          y: 50,
          fontSize: 10,
          maxWidth: 160,
        },
      ],
      plotConfig: {},
    };
    const { gcode, stats } = generateGCode(doc);
    expect(stats.pathCount).toBeGreaterThan(5);
    expect(gcode).toContain('G0 Z5');

    jest.useFakeTimers();
    const sim = new GrblSimulator({
      settings: { 100: 80, 101: 80, 102: 80, 130: 300, 131: 300, 132: 50 },
    });
    const lines = gcode
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith(';') && !l.startsWith('%'));
    for (const line of lines) {
      sim.processLine(line);
      jest.advanceTimersByTime(15000);
    }
    expect(sim.machinePosition.z).toBeGreaterThanOrEqual(5);
    sim.destroy();
    jest.useRealTimers();
  });
});
