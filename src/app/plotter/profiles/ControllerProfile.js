/**
 * Controller Profiles for GRBL-based 2D Pen Plotters.
 *
 * Abstracts pen-up/pen-down commands, serial parameters, and work-area defaults
 * away from the core drawing and G-code generation logic.
 */

export const PEN_MODES = Object.freeze({
  Z_AXIS: 'z-axis',
  SERVO_PWM: 'servo-pwm',
});

export const DEFAULT_CONTROLLER_PROFILES = Object.freeze([
  {
    id: 'grbl-28byj48-servo-z',
    name: 'Arduino Uno + 28BYJ-48 + SG90 (Z-Axis Firmware)',
    firmware: 'GRBL 1.1 (Unipolar 28BYJ-48 + Servo Z)',
    recommendedRepo: 'ArcaEge/grbl-28byj-48-pen-plotter-servo',
    baudRate: 115200,
    penMode: PEN_MODES.Z_AXIS,
    penUpCommand: 'G0 Z5',
    penDownCommand: 'G1 Z0 F300',
    penUpZ: 5,
    penDownZ: 0,
    penUpDwellMs: 150,
    penDownDwellMs: 150,
    defaultFeedRate: 500,
    defaultRapidRate: 800,
    workArea: { width: 200, height: 200 },
    homingSupported: false,
    hardwareNotes: [
      'Requires unipolar coil-sequencing GRBL fork (e.g. ArcaEge/grbl-28byj-48-pen-plotter-servo or ruizivo/GRBL-28byj-48-Servo). Standard stock GRBL expects step/dir drivers and will not drive ULN2003 boards directly.',
      'Default pinout: X-axis IN1-4 -> D5, D4, D3, D2; Y-axis IN1-4 -> A3, A2, A1, A0; SG90 Servo signal -> D11.',
      'Power ULN2003 boards and SG90 servo from an external regulated 5V supply with common GND to Arduino Uno.',
      'Calibrate $100 (X steps/mm) and $101 (Y steps/mm) for your 28BYJ-48 gear reduction and belt/leadscrew pitch.',
    ],
  },
  {
    id: 'grbl-servo-pwm',
    name: 'GRBL 0.9/1.1 + SG90 Servo (M3/M5 Spindle PWM)',
    firmware: 'GRBL Servo PWM (robottini/grbl-servo)',
    recommendedRepo: 'robottini/grbl-servo',
    baudRate: 115200,
    penMode: PEN_MODES.SERVO_PWM,
    penUpCommand: 'M3 S30',
    penDownCommand: 'M3 S90',
    penReleaseCommand: 'M5',
    penUpS: 30,
    penDownS: 90,
    penUpDwellMs: 180,
    penDownDwellMs: 180,
    defaultFeedRate: 600,
    defaultRapidRate: 1000,
    workArea: { width: 210, height: 297 },
    homingSupported: false,
    hardwareNotes: [
      'Uses spindle PWM (Pin D11) with M3 S<angle> commands for pen lift.',
      'Verify S-value range (0-255 or 0-1000 depending on $30 max spindle speed) before physical testing.',
    ],
  },
  {
    id: 'grbl-standard-z',
    name: 'Standard GRBL 1.1 (Stepper Z-Axis)',
    firmware: 'GRBL 1.1f/h',
    recommendedRepo: 'gnea/grbl',
    baudRate: 115200,
    penMode: PEN_MODES.Z_AXIS,
    penUpCommand: 'G0 Z5',
    penDownCommand: 'G1 Z-1 F400',
    penUpZ: 5,
    penDownZ: -1,
    penUpDwellMs: 0,
    penDownDwellMs: 0,
    defaultFeedRate: 1200,
    defaultRapidRate: 2400,
    workArea: { width: 300, height: 300 },
    homingSupported: true,
    hardwareNotes: [
      'Standard step/direction GRBL 1.1 controller with stepper-driven Z-axis.',
    ],
  },
]);

export function getProfileById(id) {
  return DEFAULT_CONTROLLER_PROFILES.find((p) => p.id === id) || DEFAULT_CONTROLLER_PROFILES[0];
}

export function getPenUpGCode(profile) {
  if (!profile) {
    return ['G0 Z5'];
  }
  const lines = [profile.penUpCommand || 'G0 Z5'];
  if (profile.penUpDwellMs > 0) {
    lines.push(`G4 P${(profile.penUpDwellMs / 1000).toFixed(3)}`);
  }
  return lines;
}

export function getPenDownGCode(profile) {
  if (!profile) {
    return ['G1 Z0 F300'];
  }
  const lines = [profile.penDownCommand || 'G1 Z0 F300'];
  if (profile.penDownDwellMs > 0) {
    lines.push(`G4 P${(profile.penDownDwellMs / 1000).toFixed(3)}`);
  }
  return lines;
}

export function getEndGCode(profile, { returnHome = true } = {}) {
  const lines = [...getPenUpGCode(profile)];
  if (returnHome) {
    lines.push('G0 X0 Y0');
  }
  if (profile && profile.penMode === PEN_MODES.SERVO_PWM && profile.penReleaseCommand) {
    lines.push(profile.penReleaseCommand);
  }
  lines.push('M2');
  return lines;
}
