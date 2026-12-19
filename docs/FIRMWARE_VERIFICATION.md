# Firmware Verification Report (`arduino:avr:uno`)

## 1. Build Status
- **Target FQBN:** `arduino:avr:uno` (ATmega328P, 16 MHz)
- **Compiler:** `avr-g++` via `arduino-cli 1.6.1` / `arduino:avr@1.8.8`
- **Safety Lock:** `MOTORS_POWERED_ENABLED = 0` (verified active; ULN2003 GPIO outputs forced `LOW`)
- **Result:** **PASS** (zero errors, zero warnings in project source files)
- **Third-party warning:** `LiquidCrystal_I2C.cpp:71` unused parameter `cols` (benign library warning).
- **Generated artifact:** `firmware/grbl_3stepper_uno/build/grbl_3stepper_uno.ino.hex`

## 2. ATmega328P Memory Report
| Resource | Used | Maximum | Percentage | Remaining |
|---|---|---|---|---|
| **Flash (Program Storage)** | `18,680` bytes | `32,256` bytes | **57%** | `13,576` bytes |
| **SRAM (Dynamic Memory)** | `1,637` bytes | `2,048` bytes | **79%** | `411` bytes |

> [!TIP]
> Arduino IDE warns when static SRAM exceeds 75%. Future SRAM optimization can move string literals in `gcode_controller.cpp` to `PROGMEM` (`PSTR`/`snprintf_P`) and reduce `MOTION_QUEUE_SIZE` from `8` to `4` if stack headroom needs to be increased.

## 3. AVR Compatibility Fixes Applied
1. **`config.h`:** Included `<Arduino.h>` under `#ifdef ARDUINO` (with host-test fallbacks `A0=14`, `A4=18`, `A5=19`) so pin constants resolve in all translation units.
2. **`gcode_controller.cpp`:** Replaced `strtof` (unavailable in AVR-libc) with `(float)strtod`.
3. **`grbl_3stepper_uno.ino`:** Replaced dynamic `new`/`delete` of `LiquidCrystal_I2C` with zero-heap static placement-new (eliminates heap fragmentation and `-Wdelete-non-virtual-dtor` warning).
4. **`grbl_3stepper_uno.ino`:** Added `Wire.setWireTimeout(3000, true)` under `#if defined(WIRE_HAS_TIMEOUT)` to prevent I2C bus hangs when no LCD is attached.

## 4. Verification Summary
- **Host-side C++ unit tests:** **38/38 passed** (`clang++ -std=c++14 -Wall -Wextra`).
- **Desktop app Jest tests:** `plotter-core.test.js` + `GrblPlotterWorkflow.test.js` **2/2 suites passed (10/10 tests)**.
- **Upload to Arduino Uno (`/dev/cu.usbmodem1201`):** **Succeeded** (with `MOTORS_POWERED_ENABLED = 0`).
- **Non-motion serial diagnostics:** Opened `/dev/cu.usbmodem1201` at `115200` baud; no movement commands issued.
- **Physical motor movement:** **None** (motors remain unpowered).
