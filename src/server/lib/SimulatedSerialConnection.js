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

  destroyed = false;

  sessionEpoch = 0;

  pendingImmediates = new Set();

  pendingTimers = new Set();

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

  scheduleImmediate(fn) {
    if (this.destroyed) {
      return null;
    }
    const id = setImmediate(() => {
      this.pendingImmediates.delete(id);
      if (this.destroyed) {
        return;
      }
      fn();
    });
    this.pendingImmediates.add(id);
    return id;
  }

  scheduleTimer(fn, ms) {
    if (this.destroyed) {
      return null;
    }
    const id = setTimeout(() => {
      this.pendingTimers.delete(id);
      if (this.destroyed) {
        return;
      }
      fn();
    }, ms);
    this.pendingTimers.add(id);
    return id;
  }

  clearPendingAsync() {
    for (const id of this.pendingImmediates) {
      clearImmediate(id);
    }
    this.pendingImmediates.clear();

    for (const id of this.pendingTimers) {
      clearTimeout(id);
    }
    this.pendingTimers.clear();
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
    if (this.destroyed) {
      if (typeof callback === 'function') {
        callback(new Error('Simulated serial connection destroyed'));
      }
      return;
    }

    if (this.isOpenState) {
      if (typeof callback === 'function') {
        callback(null);
      }
      return;
    }

    this.sessionEpoch += 1;
    const epoch = this.sessionEpoch;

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
      if (this.isOpenState && !this.destroyed && epoch === this.sessionEpoch) {
        this.emitLines(data);
      }
    });

    if (typeof callback === 'function') {
      callback(null);
    }

    // Emit open and GRBL startup banner asynchronously like real serial hardware
    this.scheduleImmediate(() => {
      if (!this.isOpenState || this.destroyed || epoch !== this.sessionEpoch || !this.simulator) {
        return;
      }
      this.emit('open');
      this.emitLines(this.simulator.getStartupMessage());
    });
  }

  close(callback) {
    this.sessionEpoch += 1;
    this.clearPendingAsync();

    if (!this.isOpenState) {
      if (typeof callback === 'function') {
        callback(null);
      }
      return;
    }
    this.isOpenState = false;
    if (this.simulator && typeof this.simulator.destroy === 'function') {
      this.simulator.destroy();
    }
    this.simulator = null;
    this.buffer = '';
    this.lineBuffer = '';
    this.nextErrorCode = null;
    this.emit('close', null);
    if (typeof callback === 'function') {
      callback(null);
    }
  }

  destroy() {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.sessionEpoch += 1;
    this.isOpenState = false;
    this.clearPendingAsync();

    if (this.simulator && typeof this.simulator.destroy === 'function') {
      this.simulator.destroy();
    }
    this.simulator = null;
    this.buffer = '';
    this.lineBuffer = '';
    this.nextErrorCode = null;
    this.removeAllListeners();
  }

  /**
   * Fault injection: force the next non-realtime command to return `error:<code>`.
   */
  injectNextError(code = 20) {
    if (this.destroyed || !this.isOpenState) {
      return;
    }
    this.nextErrorCode = code;
  }

  /**
   * Fault injection: simulate an unexpected USB serial disconnection.
   */
  injectDisconnect() {
    if (this.destroyed || !this.isOpenState) {
      return;
    }
    this.sessionEpoch += 1;
    this.clearPendingAsync();
    this.isOpenState = false;
    if (this.simulator && typeof this.simulator.destroy === 'function') {
      this.simulator.destroy();
    }
    this.simulator = null;
    this.buffer = '';
    this.lineBuffer = '';
    this.nextErrorCode = null;
    const err = new Error('Simulated USB serial disconnect');
    err.disconnected = true;
    this.emit('close', err);
  }

  write(data, context) {
    if (this.destroyed || !this.isOpenState || !this.simulator) {
      return;
    }

    const epoch = this.sessionEpoch;
    const filtered = this.writeFilter(data, context);
    const input = String(filtered || '');

    for (let i = 0; i < input.length; i++) {
      if (this.destroyed || !this.isOpenState || epoch !== this.sessionEpoch || !this.simulator) {
        break;
      }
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
            this.scheduleImmediate(() => {
              if (this.isOpenState && !this.destroyed && epoch === this.sessionEpoch) {
                this.emitLines(`error:${errCode}\r\n`);
              }
            });
          } else {
            this.simulator.processLineAsync(line, (response) => {
              if (this.isOpenState && !this.destroyed && epoch === this.sessionEpoch) {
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
