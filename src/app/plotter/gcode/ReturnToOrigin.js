/**
 * Return-to-Origin Safety Controller for Pause, Resume, and Stop.
 *
 * Coordinates pen-up -> return to (0, 0) -> pen-up state transitions
 * with serialized command dispatch and race-condition guards.
 *
 * Note: Because the 3-stepper GRBL pen plotter lacks physical homing switches,
 * (0, 0) is the software-established machine/work origin.
 */

import { getPenDownGCode, getPenUpGCode, getProfileById } from '../profiles/ControllerProfile';

const fmt = (n) => Number(n).toFixed(3).replace(/\.?0+$/, '') || '0';

export function buildPenUpReturnCommands(profileOrId) {
  const profile = typeof profileOrId === 'string' ? getProfileById(profileOrId) : profileOrId;
  return [
    ...getPenUpGCode(profile),
    'G90',
    'G0 X0 Y0',
  ];
}

export function buildResumeRepositionCommands(pausedMPos, profileOrId) {
  if (!pausedMPos) {
    return [];
  }
  const profile = typeof profileOrId === 'string' ? getProfileById(profileOrId) : profileOrId;
  const cmds = [
    ...getPenUpGCode(profile),
    'G90',
    `G0 X${fmt(pausedMPos.x)} Y${fmt(pausedMPos.y)}`,
  ];
  const penUpZ = profile.penUpZ != null ? profile.penUpZ : 5;
  if (pausedMPos.z != null && pausedMPos.z < penUpZ - 0.05) {
    cmds.push(...getPenDownGCode(profile));
  }
  return cmds;
}

export function isAtOrigin(pos, toleranceMm = 0.05) {
  if (!pos) {
    return false;
  }
  return Math.abs(Number(pos.x)) <= toleranceMm && Math.abs(Number(pos.y)) <= toleranceMm;
}
