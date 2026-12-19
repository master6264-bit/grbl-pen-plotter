/* eslint-env jest */
import { EventEmitter } from 'events';
import GrblController from '../GrblController';
import SimulatedSerialConnection, { SIMULATED_PORT_PATH } from '../../../lib/SimulatedSerialConnection';
import delay from '../../../lib/delay';

jest.mock('../../../lib/logger', () => {
  const loggers = new Map();
  const createLogger = () => ({
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    verbose: jest.fn(),
    debug: jest.fn(),
    silly: jest.fn(),
  });
  const logger = (namespace) => {
    if (!loggers.has(namespace)) {
      loggers.set(namespace, createLogger());
    }
    return loggers.get(namespace);
  };
  logger.loggers = loggers;
  return {
    __esModule: true,
    default: logger,
    getLevel: jest.fn(() => 'info'),
    setLevel: jest.fn(),
  };
});

const createMockEngine = () => ({
  io: { emit: jest.fn() },
  emit: jest.fn(),
  listener: {
    taskStart: jest.fn(),
    taskFinish: jest.fn(),
    taskError: jest.fn(),
    configChange: jest.fn(),
    watchDirectoryChange: jest.fn(),
  },
});

const createMockSocket = (id = 'test-socket') => {
  const events = [];
  return {
    id,
    events,
    emit: jest.fn((event, ...args) => {
      events.push({ event, args });
    }),
  };
};

class MockPortConnection extends EventEmitter {
  isOpen = false;

  writes = [];

  port = {
    set: jest.fn().mockResolvedValue(undefined),
  };

  constructor(openImpl) {
    super();
    this.openImpl = openImpl;
  }

  open(callback) {
    if (this.openImpl) {
      this.openImpl(this, callback);
      return;
    }
    this.isOpen = true;
    callback(null);
  }

  close(callback) {
    this.isOpen = false;
    if (typeof callback === 'function') {
      callback(null);
    }
  }

  write(data) {
    this.writes.push(data);
  }
}

const openSimulatedController = (controllers, port = SIMULATED_PORT_PATH) => new Promise((resolve, reject) => {
  const engine = createMockEngine();
  const controller = new GrblController(engine, {
    port,
    baudrate: 115200,
  });
  controllers.push(controller);

  const socket = createMockSocket('sim-socket');
  controller.addConnection(socket);

  const timeout = setTimeout(() => {
    reject(new Error('Timed out waiting for simulated GRBL startup'));
  }, 5000);

  const origEmit = socket.emit;
  socket.emit = jest.fn((event, ...args) => {
    origEmit(event, ...args);
    if (event === 'serialport:read' && String(args[0]).includes('Grbl 1.1')) {
      clearTimeout(timeout);
      resolve({ controller, socket, engine });
    }
  });

  controller.open((err) => {
    if (err) {
      clearTimeout(timeout);
      reject(err);
    }
  });
});

describe('GrblController Lifecycle & Teardown (R3)', () => {
  const activeControllers = [];
  const activeConnections = [];
  let uncaughtErrors = [];

  const onUncaught = (err) => {
    uncaughtErrors.push(err);
  };

  beforeEach(() => {
    uncaughtErrors = [];
    process.on('uncaughtException', onUncaught);
    process.on('unhandledRejection', onUncaught);
  });

  afterEach(() => {
    process.off('uncaughtException', onUncaught);
    process.off('unhandledRejection', onUncaught);
    while (activeControllers.length > 0) {
      const ctrl = activeControllers.pop();
      try {
        ctrl.destroy();
      } catch (_err) {
        // ignore cleanup error in teardown
      }
    }
    while (activeConnections.length > 0) {
      const conn = activeConnections.pop();
      try {
        if (typeof conn.destroy === 'function') {
          conn.destroy();
        } else if (typeof conn.close === 'function' && conn.isOpen) {
          conn.close(() => {});
        }
      } catch (_err) {
        // ignore cleanup error in teardown
      }
    }
  });

  test('destroy() during startup (pending 50ms controller:ready delay) does not throw or fire controller:ready', async () => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller);

    const conn = new MockPortConnection();
    controller.connection = conn;
    conn.isOpen = true;

    const triggerSpy = jest.spyOn(controller.event, 'trigger');

    // Trigger startup -> sets initialized=true and starts initController() with 50ms delay
    controller.connectionEventListener.data('Grbl 1.1h [\'$\' for help]');
    expect(controller.initialized).toBe(true);

    // Destroy before the 50ms delay resolves
    controller.destroy();

    await delay(100);

    expect(uncaughtErrors).toEqual([]);
    expect(triggerSpy).not.toHaveBeenCalledWith('controller:ready');
  });

  test('destroy() while open() setOptions 100ms delay is pending rejects open callback and does not mutate state', async () => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
      pin: { dtr: true, rts: false },
    });
    activeControllers.push(controller);

    const conn = new MockPortConnection();
    controller.connection = conn;

    const socket = createMockSocket();
    controller.addConnection(socket);

    const openCallback = jest.fn();
    controller.open(openCallback);

    // Destroy while first delay(100) before connection.port.set is pending
    controller.destroy();

    await delay(250);

    expect(uncaughtErrors).toEqual([]);
    expect(conn.port.set).not.toHaveBeenCalled();
    expect(openCallback).toHaveBeenCalledTimes(1);
    expect(openCallback.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(socket.events.some((e) => e.event === 'serialport:open')).toBe(false);
  });

  test('destroy() while async connection.open() is still pending settles callback with error and detaches listeners', async () => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller);

    let capturedOpenCb = null;
    const conn = new MockPortConnection((instance, cb) => {
      capturedOpenCb = () => {
        instance.isOpen = true;
        cb(null);
      };
    });
    controller.connection = conn;

    const socket = createMockSocket();
    controller.addConnection(socket);

    const openCallback = jest.fn();
    controller.open(openCallback);
    controller.destroy();

    // Simulate underlying serial driver finally resolving open after destroy
    capturedOpenCb();
    await delay(50);

    expect(uncaughtErrors).toEqual([]);
    expect(openCallback).toHaveBeenCalledTimes(1);
    expect(openCallback.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(socket.events.some((e) => e.event === 'serialport:open')).toBe(false);
    expect(conn.listenerCount('data')).toBe(0);
    expect(conn.listenerCount('close')).toBe(0);
    expect(conn.listenerCount('error')).toBe(0);
  });

  test('open() error detaches connection listeners', () => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller);

    const openErr = new Error('Permission denied');
    const conn = new MockPortConnection((_instance, cb) => cb(openErr));
    controller.connection = conn;

    const openCallback = jest.fn();
    controller.open(openCallback);

    expect(openCallback).toHaveBeenCalledWith(openErr);
    expect(conn.listenerCount('data')).toBe(0);
    expect(conn.listenerCount('close')).toBe(0);
    expect(conn.listenerCount('error')).toBe(0);
  });

  test('destroy() during gcode:stop({ force: true }) 500ms delay and during reset is safe', async () => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller);

    const conn = new MockPortConnection();
    conn.isOpen = true;
    controller.connection = conn;
    controller.state = { status: { activeState: 'Run' } };

    controller.command('gcode:stop', { force: true });
    expect(conn.writes).toContain('!');

    controller.state = { status: { activeState: 'Hold' } };
    controller.destroy();

    await delay(560);

    expect(uncaughtErrors).toEqual([]);
    expect(conn.writes).not.toContain('\x18');

    // Also verify destroy() immediately after command('reset')
    const controller2 = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller2);
    const conn2 = new MockPortConnection();
    conn2.isOpen = true;
    controller2.connection = conn2;

    controller2.command('reset');
    controller2.destroy();
    expect(uncaughtErrors).toEqual([]);
  });

  test('destroy() during active G-code streaming on sim://grbl-pen-plotter stops simulator and query timers cleanly', async () => {
    const { controller, socket } = await openSimulatedController(activeControllers);

    const gcode = [
      'G21',
      'G90',
      'G0 Z5',
      'G0 X5 Y5',
      'G1 Z0 F12000',
      'G1 X30 Y5 F12000',
      'G1 X30 Y30',
      'G1 X5 Y30',
      'G1 X5 Y5',
      'G4 P0.25',
      'G0 Z5',
      'M2',
    ].join('\n');

    await new Promise((resolve, reject) => {
      controller.command('gcode:load', 'stream-destroy.gcode', gcode, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });

    const simConn = controller.connection;
    const sim = simConn.simulator;
    expect(sim).toBeTruthy();

    controller.command('gcode:start');

    // Wait until streaming has begun sending lines to simulator
    await new Promise((resolve) => {
      const check = () => {
        if (controller.sender && controller.sender.state.sent >= 1) {
          resolve();
        } else {
          setTimeout(check, 10);
        }
      };
      check();
    });

    controller.destroy();

    expect(controller.queryTimer).toBeNull();
    expect(controller.isClose()).toBe(true);
    expect(simConn.isClose).toBe(true);
    expect(sim.plannerTimer).toBeNull();

    const eventCountAtDestroy = socket.events.length;
    await delay(150);
    expect(socket.events.length).toBe(eventCountAtDestroy);
    expect(uncaughtErrors).toEqual([]);
  });

  test('repeated destroy() calls are idempotent and do not throw', async () => {
    const { controller } = await openSimulatedController(activeControllers);

    expect(() => {
      controller.destroy();
      controller.destroy();
      controller.destroy();
    }).not.toThrow();
    expect(uncaughtErrors).toEqual([]);
  });

  test('disconnect (sim:inject-disconnect & connection close event) during active streaming tears down cleanly and allows reconnect', async () => {
    const { controller, socket } = await openSimulatedController(activeControllers);

    const gcode = [
      'G21',
      'G90',
      'G0 Z5',
      'G1 Z0 F6000',
      'G1 X40 Y0 F6000',
      'G1 X40 Y40',
      'G1 X0 Y40',
      'G1 X0 Y0',
      'M2',
    ].join('\n');

    await new Promise((resolve, reject) => {
      controller.command('gcode:load', 'disconnect.gcode', gcode, (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });

    const closePromise = new Promise((resolve) => {
      const prevEmit = socket.emit;
      socket.emit = jest.fn((event, ...args) => {
        prevEmit(event, ...args);
        if (event === 'serialport:close') {
          resolve(args[0]);
        }
      });
    });

    controller.command('gcode:start');
    await delay(20);
    controller.command('sim:inject-disconnect');

    const closePayload = await closePromise;
    expect(closePayload).toEqual({
      port: SIMULATED_PORT_PATH,
      inuse: false,
      lost: true,
    });
    expect(controller.queryTimer).toBeNull();
    expect(controller.isClose()).toBe(true);

    // Reconnect with a fresh GrblController on sim://grbl-pen-plotter
    const reconnected = await openSimulatedController(activeControllers);
    expect(reconnected.controller.isOpen()).toBe(true);
    reconnected.controller.destroy();
  });

  test('unexpected connection.emit("close") during active streaming does not leak timers or throw', async () => {
    const { controller, socket } = await openSimulatedController(activeControllers);

    await new Promise((resolve, reject) => {
      controller.command('gcode:load', 'emit-close.gcode', 'G21\nG0 X10 Y10\nM2', (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });

    controller.command('gcode:start');
    controller.connection.emit('close', new Error('Unexpected USB disconnect'));

    await delay(50);

    expect(socket.events.some((e) => e.event === 'serialport:close' && e.args[0].lost === true)).toBe(true);
    expect(controller.queryTimer).toBeNull();
    expect(uncaughtErrors).toEqual([]);
  });

  test.each([
    [
      'minimal mock connection without close or removeAllListeners',
      () => ({ isOpen: true, write: jest.fn() }),
    ],
    [
      'throwing mock connection where removeAllListeners and close throw',
      () => ({
        isOpen: true,
        write: jest.fn(),
        removeAllListeners: jest.fn(() => {
          throw new Error('removeAllListeners failure');
        }),
        close: jest.fn(() => {
          throw new Error('close failure');
        }),
      }),
    ],
  ])('error-isolated cleanup with %s still clears queryTimer and subcomponents', (_label, makeConn) => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller);

    controller.connection = makeConn();
    controller.addConnection(createMockSocket());

    expect(() => controller.destroy()).not.toThrow();
    expect(controller.queryTimer).toBeNull();
    expect(controller.throttledQueryActivity).toBeNull();
    expect(controller.throttledQueryParserState).toBeNull();
    expect(controller.connection).toBeNull();
    expect(controller.runner).toBeNull();
    expect(controller.feeder).toBeNull();
    expect(controller.sender).toBeNull();
    expect(controller.workflow).toBeNull();
    expect(controller.event).toBeNull();
    expect(controller.sockets).toEqual({});
  });

  test('repeated open() / close() / open() on SimulatedSerialConnection and GrblController does not duplicate listeners or leak timers', async () => {
    // 1. Rapid SimulatedSerialConnection open -> close -> open
    const simConn = new SimulatedSerialConnection({ path: SIMULATED_PORT_PATH, baudRate: 115200 });
    activeConnections.push(simConn);

    const openEvents = [];
    const dataLines = [];
    simConn.on('open', () => openEvents.push('open'));
    simConn.on('data', (line) => dataLines.push(line));

    simConn.open();
    simConn.close();
    simConn.open();

    await delay(50);

    // Only the second open() should emit 'open' and startup banner
    expect(openEvents).toHaveLength(1);
    expect(dataLines.filter((l) => l.includes('Grbl 1.1'))).toHaveLength(1);

    const sim = simConn.simulator;
    simConn.close();
    expect(sim.plannerTimer).toBeNull();

    // 2. Repeated open() / close() / open() on GrblController
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller);

    const reusableConn = new MockPortConnection();
    controller.connection = reusableConn;

    await new Promise((resolve, reject) => {
      controller.open((err) => (err ? reject(err) : resolve()));
    });
    expect(reusableConn.listenerCount('data')).toBe(1);
    expect(reusableConn.listenerCount('close')).toBe(1);
    expect(reusableConn.listenerCount('error')).toBe(1);

    await new Promise((resolve, reject) => {
      controller.close((err) => (err ? reject(err) : resolve()));
    });
    expect(reusableConn.listenerCount('data')).toBe(0);
    expect(reusableConn.listenerCount('close')).toBe(0);
    expect(reusableConn.listenerCount('error')).toBe(0);

    await new Promise((resolve, reject) => {
      controller.open((err) => (err ? reject(err) : resolve()));
    });
    expect(reusableConn.listenerCount('data')).toBe(1);
    expect(reusableConn.listenerCount('close')).toBe(1);
    expect(reusableConn.listenerCount('error')).toBe(1);

    controller.destroy();
  });

  test('post-destroy command(), write(), writeln(), close(), open(), addConnection(), removeConnection(), and status getter do not throw', () => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
    });
    activeControllers.push(controller);
    controller.destroy();

    const sock = createMockSocket();
    const cb = jest.fn();

    expect(() => controller.command('gcode:start')).not.toThrow();
    expect(() => controller.command('gcode:stop', { force: true })).not.toThrow();
    expect(() => controller.command('reset')).not.toThrow();
    expect(() => controller.command('sim:inject-error', 20)).not.toThrow();
    expect(() => controller.write('?')).not.toThrow();
    expect(() => controller.writeln('G0 X0')).not.toThrow();
    expect(() => controller.close()).not.toThrow();
    expect(() => controller.close(cb)).not.toThrow();
    expect(() => controller.open(cb)).not.toThrow();
    expect(() => controller.addConnection(sock)).not.toThrow();
    expect(() => controller.removeConnection(sock)).not.toThrow();
    expect(() => controller.status).not.toThrow();
  });

  test('sim:inject-error forwards explicit error code (e.g. 22) and defaults to 20', async () => {
    const { controller, socket } = await openSimulatedController(activeControllers);

    const waitForRead = (expectedSubstring) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for "${expectedSubstring}"`)), 2000);
      const prevEmit = socket.emit;
      socket.emit = jest.fn((event, ...args) => {
        prevEmit(event, ...args);
        if (event === 'serialport:read' && String(args[0]).includes(expectedSubstring)) {
          clearTimeout(timer);
          socket.emit = prevEmit;
          resolve(args[0]);
        }
      });
    });

    const err22Promise = waitForRead('error:22');
    controller.command('sim:inject-error', 22);
    controller.writeln('G0 X5 Y5');
    await expect(err22Promise).resolves.toContain('error:22');

    const err20Promise = waitForRead('error:20');
    controller.command('sim:inject-error');
    controller.writeln('G0 X10 Y10');
    await expect(err20Promise).resolves.toContain('error:20');

    controller.destroy();
  });

  test('open() with pin: { dtr: true } on SimulatedSerialConnection succeeds cleanly', async () => {
    const controller = new GrblController(createMockEngine(), {
      port: SIMULATED_PORT_PATH,
      baudrate: 115200,
      pin: { dtr: true },
    });
    activeControllers.push(controller);

    const openErr = await new Promise((resolve) => {
      controller.open((err) => resolve(err || null));
    });

    expect(openErr).toBeNull();
    expect(controller.isOpen()).toBe(true);
    expect(uncaughtErrors).toEqual([]);
    controller.destroy();
  });

  test('close() during open() setOptions 100ms delay does not emit serialport:open after serialport:close', async () => {
    const controller = new GrblController(createMockEngine(), {
      port: '/dev/null',
      baudrate: 115200,
      rtscts: false,
      pin: { dtr: true, rts: false },
    });
    activeControllers.push(controller);

    const conn = new MockPortConnection();
    controller.connection = conn;

    const socket = createMockSocket();
    controller.addConnection(socket);

    const openCallback = jest.fn();
    controller.open(openCallback);

    const closeErr = await new Promise((resolve) => {
      controller.close((err) => resolve(err || null));
    });

    await delay(250);

    expect(closeErr).toBeNull();
    expect(uncaughtErrors).toEqual([]);
    expect(conn.port.set).not.toHaveBeenCalled();
    expect(openCallback).toHaveBeenCalledTimes(1);
    expect(openCallback.mock.calls[0][0]).toBeInstanceOf(Error);

    const eventNames = socket.events.map((e) => e.event);
    expect(eventNames).toContain('serialport:close');
    expect(eventNames).not.toContain('serialport:open');
  });
});
