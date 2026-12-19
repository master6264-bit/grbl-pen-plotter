# Serial Communication Diagnostics (`/dev/cu.usbmodem1201`)

**Board:** Arduino Uno R3 (`arduino:avr:uno`, ATmega328P)  
**Port:** `/dev/cu.usbmodem1201`  
**Baud Rate:** `115200` (8N1)  
**Safety Lock:** `MOTORS_POWERED_ENABLED = 0`

## 1. Commands Tested (Non-Motion Only)
- Startup banner wait (2.5 s after explicit `TIOCM_DTR` low→high reset pulse)
- `M115\n`, `?\n`, `$$\n`, `$\n`, `M114\n`, `G99\n`
- No `G0`/`G1`/`G2`/`G3` or motion commands were sent.

## 2. Observed Results
- `arduino-cli upload` succeeds consistently on `/dev/cu.usbmodem1201`.
- `lsof /dev/cu.usbmodem1201` confirmed no conflicting process holds the port.
- Both `arduino-cli monitor` and raw Python `termios` (115200 8N1, explicit DTR reset) returned **`0` bytes** (`b''`).

## 3. Mitigations Applied
1. **AVR SRAM Hardening:** Moved format strings in `gcode_controller.cpp` to Flash (`PROGMEM` / `snprintf_P` / `PSTR`), sized `MOTION_QUEUE_SIZE` to `4`, and `SERIAL_LINE_BUF_SIZE` to `80`. Reduced static SRAM from **1,637 B (79%, 411 B free)** to **1,417 B (69%, 631 B free)** — eliminating the Arduino low-memory warning.
2. **I2C Timeout Guard:** Added `Wire.setWireTimeout(3000, true)` in `grbl_3stepper_uno.ino` so absent I2C LCD hardware cannot hang `Wire.endTransmission()`.

## 4. Recommended Next Hardware Check
- Flash a minimal `Serial.println("OK")` sanity sketch (without `Wire`) or test in Arduino IDE Serial Monitor at `115200` baud to isolate USB-serial bridge behavior vs. `Wire` initialization when SDA/SCL (`A4`/`A5`) are floating without pull-ups.
