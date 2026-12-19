import SimulatedSerialConnection, { SIMULATED_PORT_PATH } from '../SimulatedSerialConnection';

describe('SimulatedSerialConnection', () => {
  test('opens, emits GRBL startup, processes G-code and realtime ?, and supports fault injection', (done) => {
    const conn = new SimulatedSerialConnection({ path: SIMULATED_PORT_PATH, baudRate: 115200 });
    const received = [];

    conn.on('data', (line) => {
      received.push(line);
      if (received.length === 1) {
        expect(line).toMatch(/Grbl 1\.1/);
        conn.write('G21\n');
      } else if (line === 'ok' && received.filter((l) => l === 'ok').length === 1) {
        conn.write('?');
      } else if (line.startsWith('<')) {
        expect(line).toContain('MPos:');
        conn.injectNextError(20);
        conn.write('G0 X10 Y10\n');
      } else if (line === 'error:20') {
        conn.on('close', (err) => {
          expect(err).toBeTruthy();
          expect(err.disconnected).toBe(true);
          expect(conn.isClose).toBe(true);
          done();
        });
        conn.injectDisconnect();
      }
    });

    conn.open((err) => {
      expect(err).toBeNull();
      expect(conn.isOpen).toBe(true);
    });
  });
});
