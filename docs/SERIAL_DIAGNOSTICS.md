# Serial Communication Diagnostics (`/dev/cu.usbmodem1201`)

**Board:** Arduino Uno R3 (`arduino:avr:uno`, ATmega328P)  
**Port:** `/dev/cu.usbmodem1201`  
**Baud Rate:** `115200` (8N1)  
**Safety Lock:** `MOTORS_POWERED_ENABLED = 0`

## 1. Root Cause (Proven)
1. **Minimal serial sanity sketch** (no `Wire`, no `LiquidCrystal_I2C`): booted immediately and emitted `SANITY_READY_115200\r\nBEAT\r\n`, echoing `PING\nOK\r\n`. This proved the Uno hardware, USB cable, `/dev/cu.usbmodem1201`, 115200 baud, and DTR reset work properly.
2. **Instrumented production firmware**: emitted `DBG:1_serial_ok` and `DBG:2_wire_ok`, then **hung inside `g_controller.begin()`** on `I2CLcdBackend::probe()` → `Wire.endTransmission()` because **no I2C LCD with pull-up resistors is physically wired to `A4`/`A5`**.
3. **Fix:** Added `#define LCD_I2C_ENABLED 0` in `firmware/grbl_3stepper_uno/config.h`. When `0`, `Wire.begin()` and `Wire.endTransmission()` are skipped so floating SDA/SCL cannot hang boot. Set to `1` once the 16×2 I2C LCD is physically connected.

## 2. Live Safe Serial Verification (Actual Arduino Uno R3)
No motion commands (`G0`/`G1`/`G2`/`G3`) were sent.

| Command | Live Response from `/dev/cu.usbmodem1201` |
|---|---|
| *(startup)* | `Grbl 1.1h-3stepper ['$' for help]` |
| `M115` | `FIRMWARE_NAME:Grbl3Stepper VERSION:1.1h-3stepper` / `ok` |
| `?` | `<Idle\|MPos:?,?,?\|FS:500,0>` |
| `$$` | `$100=?` … `$132=?` / `ok` |
| `$` | `[HLP:$$ $? $X G0 G1 G4 G21 G90 G91 G92 M2 M17 M18 M84 M114 M115 M117 M300]` / `ok` |
| `M114` | `<Idle\|MPos:?,?,?\|FS:500,0>` / `ok` |
| `G99` | `error:20` |

> [!NOTE]
> **Follow-up AVR finding:** Default AVR-libc `snprintf_P` omits float `%f` formatting, so `MPos` and `$$` values print `?`. Replacing `%.3f`/`%.1f` with `dtostrf()` is the next quick improvement before physical commissioning.

## 3. Final Uploaded Artifact
- **File:** `firmware/grbl_3stepper_uno/build/grbl_3stepper_uno.ino.hex`
- **SHA-256:** `5cda57599d138134831c0661254740cbb3d269bc13e9e2997010645db7643395`
- **Flash:** `18,644` / `32,256` bytes (**57%**)
- **SRAM:** `1,417` / `2,048` bytes (**69%**, `631` bytes free — no warning)
