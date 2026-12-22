/**
 * Local Single-Stroke Handwriting Font & Style Presets.
 *
 * Uses deterministic, seeded variations on single-line vector glyphs so that
 * live canvas previews match the plotted G-code 1:1 with zero external font
 * dependencies and zero hollow/double-stroke outline artifacts.
 */

export const HANDWRITING_PRESETS = [
  {
    id: 'natural',
    name: 'Natural Handwriting',
    styleLabel: 'Organic Print-Cursive',
    sample: 'The quick brown fox jumps over the lazy dog.',
    defaults: {
      fontSize: 10,
      letterSpacing: 1.4,
      wordSpacing: 1.2,
      lineHeight: 1.5,
      paragraphSpacing: 6,
      slantDeg: 6,
      baselineJitter: 0.35,
      rotationJitter: 2.5,
      spacingJitter: 0.12,
    },
  },
  {
    id: 'neat',
    name: 'Neat Handwriting',
    styleLabel: 'Clean Upright Print',
    sample: 'Precision robotics for everyday tasks.',
    defaults: {
      fontSize: 10,
      letterSpacing: 1.5,
      wordSpacing: 1.1,
      lineHeight: 1.45,
      paragraphSpacing: 5,
      slantDeg: 0,
      baselineJitter: 0.1,
      rotationJitter: 0.8,
      spacingJitter: 0.04,
    },
  },
  {
    id: 'casual',
    name: 'Casual Handwriting',
    styleLabel: 'Relaxed Slanted Script',
    sample: 'Designed and built with care.',
    defaults: {
      fontSize: 11,
      letterSpacing: 1.3,
      wordSpacing: 1.35,
      lineHeight: 1.55,
      paragraphSpacing: 7,
      slantDeg: 10,
      baselineJitter: 0.5,
      rotationJitter: 3.5,
      spacingJitter: 0.18,
    },
  },
  {
    id: 'compact',
    name: 'Compact Handwriting',
    styleLabel: 'Dense Notebook',
    sample: 'Compact notes for tight margins.',
    defaults: {
      fontSize: 7.5,
      letterSpacing: 1.2,
      wordSpacing: 1.0,
      lineHeight: 1.35,
      paragraphSpacing: 4,
      slantDeg: 4,
      baselineJitter: 0.2,
      rotationJitter: 1.5,
      spacingJitter: 0.08,
    },
  },
  {
    id: 'large',
    name: 'Large Handwriting',
    styleLabel: 'Expressive Display',
    sample: 'Bold strokes on paper.',
    defaults: {
      fontSize: 16,
      letterSpacing: 1.6,
      wordSpacing: 1.3,
      lineHeight: 1.6,
      paragraphSpacing: 9,
      slantDeg: 5,
      baselineJitter: 0.45,
      rotationJitter: 2.0,
      spacingJitter: 0.14,
    },
  },
];

export function getHandwritingPreset(id) {
  return HANDWRITING_PRESETS.find((p) => p.id === id) || HANDWRITING_PRESETS[0];
}

/**
 * Deterministic pseudo-random in [-1, 1] for consistent preview & plot output.
 */
export function seededJitter(index, salt = 0) {
  const x = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}
