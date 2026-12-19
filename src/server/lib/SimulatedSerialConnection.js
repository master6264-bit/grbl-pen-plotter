import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';

// Load GrblSimulator from packaged server/lib or repository root grbl-simulator
const simulatorCandidates = [
  path.resolve(__dirname, './grbl-simulator.js'),
  path.resolve(__dirname, '../../../grbl-simulator/grbl-simulator.js'),
];
const simulatorPath = simulatorCandidates.find((p) => fs.existsSync(p));
if (!simulatorPath) {
  throw new Error(`Unable to locate grbl-simulator.js in: ${simulatorCandidates.join(', ')}`);
}
// eslint-disable-next-line import/no-dynamic-require
const GrblSimulator = require(simulatorPath);

export const SIMULATED_PORT_PATH = 'sim://grbl-pen-plotter';
export const SIMULATED_PORT_MANUFACTURER = '[SIMULATED] GRBL 1.1 Pen Plotter (28BYJ-48 + SG90)';

class SimulatedSerialConnection extends EventEmitter {
  type = 'simulated';

  writeFilter = (data) => data;

  isOpenState = false;

  buffer = '';

  lineBuffer = '';

  simulator = null;

  nextErrorCode = null;

  settings = {
    path: SIMULATED_PORT_PATH,
    baudRate: 115200,
  };

  constructor(options = {}) {
    super();
    const { writeFilter, ...rest } = { ...options };
    if (typeof writeFilter === 'function') {
      this.writeFilter = writeFilter;
    }
    this.settings = { ...this.settings, ...rest };
  }

  get isOpen() {
    return this.isOpenState;
  }

  get isClose() {
    return !this.isOpenState;
  }

  toIdent() {
    return JSON.stringify({ type: 'simulated', path: this.settings.path });
  }

  emitLines(chunk) {
    this.lineBuffer += String(chunk || '');
    const parts = this.lineBuffer.split(/\r?\n/);
    this.lineBuffer = parts.pop() || '';
    for (const line of parts) {
      const trimmed = line.replace(/\r$/, '');
      if (trimmed.length > 0) {
        this.emit('data', trimmed);
      }
    }
  }

  open(callback) {
    if (this.isOpenState) {
      if (typeof callback === 'function') callback(null);
      return;
    }

    this.simulator = new GrblSimulator({
      // Pen-plotter friendly 200x200mm work area defaults
      settings: {
        110: 800,
        111: 800,
        130: 200,
        131: 200,
      },
    });
    this.buffer = '';
    this.lineBuffer = '';
    this.nextErrorCode = null;
    this.isOpenState = true;

    this.simulator.on('data', (data) => {
      if (this.isOpenState) {
        this.emitLines(data);
      }
    });

    if (typeof callback === 'function') {
      callback(null);
    }

    // Emit open and GRBL startup banner asynchronously like real serial hardware
    setImmediate(() => {
      if (!this.isOpenState) return;
      this.emit('open');
      this.emitLines(this.simulator.getStartupMessage());
    });
  }

  close(callback) {
    if (!this.isOpenState) {
      if (typeof callback === 'function') callback(null);
      return;
    }
    this.isOpenState = false;
    if (this.simulator && typeof this.simulator.destroy === 'function') {
      this.simulator.destroy();
    }
    this.simulator = null;
    this.buffer = '';
    this.lineBuffer = '';
    this.emit('close', null);
    if (typeof callback === 'function') {
      callback(null);
    }
  }

  /**
   * Fault injection: force the next non-realtime command to return `error:<code>`.
   */
  injectNextError(code = 20) {
    this.nextErrorCode = code;
  }

  /**
   * Fault injection: simulate an unexpected USB serial disconnection.
   */
  injectDisconnect() {
    if (!this.isOpenState) return;
    this.isOpenState = false;
    if (this.simulator && typeof this.simulator.destroy === 'function') {
      this.simulator.destroy();
    }
    this.simulator = null;
    this.buffer = '';
    this.lineBuffer = '';
    const err = new Error('Simulated USB serial disconnect');
    err.disconnected = true;
    this.emit('close', err);
  }

  write(data, context) {
    if (!this.isOpenState || !this.simulator) {
      return;
    }

    const filtered = this.writeFilter(data, context);
    const input = String(filtered || '');

    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      const code = char.charCodeAt(0);
      const isRealtime = char === '?' || char === '!' || char === '~' || char === '\x18' || (code >= 0x80 && code <= 0xFF);

      if (isRealtime) {
        const response = this.simulator.processRealtimeCommand(char);
        if (response) {
          this.emitLines(response);
        }
        continue;
      }

      if (char === '\n' || char === '\r') {
        const line = this.buffer.trim();
        this.buffer = '';
        if (line) {
          if (this.nextErrorCode != null) {
            const errCode = this.nextErrorCode;
            this.nextErrorCode = null;
            setImmediate(() => {
              if (this.isOpenState) {
                this.emitLines(`error:${errCode}\r\n`);
              }
            });
          } else {
            this.simulator.processLineAsync(line, (response) => {
              if (this.isOpenState) {
                this.emitLines(response);
              }
            });
          }
        }
      } else {
        this.buffer += char;
      }
    }
  }

  unwrite() {
    // No-op for simulated stream
  }
}

export default SimulatedSerialConnection;
