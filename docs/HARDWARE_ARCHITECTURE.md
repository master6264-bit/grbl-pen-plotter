# Hardware Architecture, Wiring Specification & Power Design

**Target System:** Three-Stepper GRBL-Compatible Pen Plotter  
**Controller:** Arduino Uno R3 (ATmega328P, 16 MHz, 32 KB Flash, 2 KB SRAM, 1 KB EEPROM)  
**Motion:** 3× 28BYJ-48 (5V unipolar) + 3× ULN2003 driver boards  
**UI / Feedback:** 16×2 I2C Character LCD + 5V Piezo Buzzer  
**Host Connection:** USB Serial to macOS at `115200` baud  

> [!IMPORTANT]
> **Current Physical Status:** Arduino is connected to Mac over USB running a SerialLoom test sketch. All three motor **signal** wires are connected. Motor **power** is **NOT** connected, and no suitable external regulated 5V supply is currently available. LCD and buzzer are **NOT** yet physically installed. **Do not energize motors, run physical G-code, home, or calibrate until an appropriate external 5V supply is installed and verified.**

---

## 1. Component Status Classification

| Component | Status | Notes |
|---|---|---|
| Arduino Uno R3 (ATmega328P) | **Verified** | Connected via USB serial at `115200` baud |
| X/Y/Z 28BYJ-48 Motors (3×) | **Signal wired, unpowered** | No external 5V supply connected yet |
| ULN2003 Driver Boards (3×) | **Signal wired, unpowered** | Motor power jumper/rails NOT connected |
| External Regulated 5V Motor PSU | **Not available / Required** | Must be sourced before powering any motor |
| 16×2 Character LCD + I2C Backpack | **Proposed / Not installed** | Verify backpack supply voltage (5V vs 3.3V) & address (`0x27` / `0x3F`) |
| 5V Piezo Buzzer (Active preferred) | **Proposed / Not installed** | Confirm active vs. passive & current draw before wiring |
| NPN Transistor + Resistors (optional buzzer driver) | **Proposed / Recommended** | Use if buzzer draw > 20 mA or for inductive/capacitive protection |

---

## 2. Final Pin Allocation (Arduino Uno R3)

### 2.1 Existing Motor Signal Allocation (Preserved)

| Axis | ULN2003 Input | Arduino Pin | Hardware Status | Notes |
|---|---|---|---|---|
| **X** | IN1 | `D2` | Existing (signal wired) | Horizontal axis |
| **X** | IN2 | `D3` | Existing (signal wired) | Horizontal axis |
| **X** | IN3 | `D4` | Existing (signal wired) | Horizontal axis |
| **X** | IN4 | `D5` | Existing (signal wired) | Horizontal axis |
| **Y** | IN1 | `D6` | Existing (signal wired) | Vertical axis |
| **Y** | IN2 | `D7` | Existing (signal wired) | Vertical axis |
| **Y** | IN3 | `D8` | Existing (signal wired) | Vertical axis |
| **Y** | IN4 | `D9` | Existing (signal wired) | Vertical axis |
| **Z** | IN1 | `D10` | Existing (signal wired) | Pen lift/lower (NO servo) |
| **Z** | IN2 | `D11` | Existing (signal wired) | Pen lift/lower |
| **Z** | IN3 | `D12` | Existing (signal wired) | Pen lift/lower |
| **Z** | IN4 | `D13` | Existing (signal wired) | **See D13 note below** |

#### D13 Onboard LED Circuitry Note
On the Arduino Uno R3, `D13` is buffered by an op-amp (LMV358) driving the onboard `L` LED. It does **not** directly load the pin heavily when `D13` is configured as an output driving a ULN2003 Darlington input (ULN2003 input current is ~0.9–1.35 mA at 5V). However:
- During bootloader reset, the Uno flashes `D13` briefly. With motor power **off** this is harmless; with motor power **on**, a single coil on the Z motor may briefly pulse during reset/upload.
- **Decision:** Preserve `D13` as `Z_IN4` as requested. Do **not** silently remap pins. Because the Z-axis uses `deenergizeIdle` and moves only a small number of steps during reset flicker, this is acceptable. If unwanted Z-axis twitching is observed during commissioning, the justified alternative is to move `Z_IN4` to `A1`.

#### ULN2003 Phase Order Verification
Standard 28BYJ-48 + ULN2003 boards expect coil energization sequence in physical pin order `(IN1, IN3, IN2, IN4)` for 4-step wave/full-step or 8-step half-step stepping. Our firmware explicitly configures `PHASE_ORDER_IN1_IN3_IN2_IN4` in `config.h` so `STEP_SEQ` drives coils in the exact order required by 28BYJ-48 internal stator windings (64:1 gear ratio, ~4096 half-steps per revolution).

### 2.2 Proposed LCD & Buzzer Pin Allocation

| Component | Pin / Rail | Arduino Connection | Status | Notes |
|---|---|---|---|---|
| 16×2 I2C LCD | `SDA` | `A4` | Proposed (not installed) | Hardware I2C TWI (`SDA`) |
| 16×2 I2C LCD | `SCL` | `A5` | Proposed (not installed) | Hardware I2C TWI (`SCL`) |
| 16×2 I2C LCD | `VCC` | `5V` | Proposed (not installed) | Verify backpack is 5V-compatible (~20–40 mA w/ backlight) |
| 16×2 I2C LCD | `GND` | `GND` | Proposed (not installed) | Common ground |
| Piezo Buzzer | Signal | `A0` (digital output) | Proposed (not installed) | No conflict with I2C or D2–D13 |
| Piezo Buzzer | `GND` | `GND` | Proposed (not installed) | Common ground |
| Reserved | — | `A1`, `A2`, `A3` | Reserved | Future limit switches / expansion |

**Pin Conflict Verification:**
- `D0` / `D1`: Hardware UART (USB Serial at `115200` baud) — untouched.
- `D2`–`D13`: 3× ULN2003 inputs — no overlap.
- `A0`: Digital output for piezo buzzer — no overlap.
- `A1`–`A3`: Reserved — no overlap.
- `A4` / `A5`: Hardware I2C (`Wire`) for 16×2 LCD — no overlap.

### 2.3 Buzzer Driver Circuit Guidance
- **Active 5V buzzer (typical 15–30 mA):** Recommended for simple, reliable beeps. If measured current is **≤ 20 mA**, direct drive from `A0` with a 100 Ω series resistor is acceptable. If **> 20 mA** or unknown, use an NPN transistor driver (e.g., 2N2222 / S8050) with a 1 kΩ base resistor, buzzer between `5V` and collector, and emitter to `GND`.
- **Passive piezo element:** Drive via `A0` using a 100–220 Ω current-limiting resistor. Firmware supports both modes via `#define BUZZER_MODE_ACTIVE 1` (default) or `0` (passive tone).

---

## 3. Power Distribution Architecture & Current Calculations

### 3.1 Why Motors Must NOT Use Arduino 5V Rail
- USB 2.0 supplies at most **500 mA** (polyfuse limited on Uno R3).
- Uno onboard 5V regulator (NCP1117 / AMS1117) dissipates heat above ~400–500 mA and is NOT rated for inductive motor loads.
- Energizing three 28BYJ-48 motors from the Uno `5V` pin risks voltage sag, brownout resets, USB port damage, and erratic motion.

### 3.2 Motor Current Budget (28BYJ-48, 5V Unipolar)
Actual 28BYJ-48 (5V) windings typically have DC resistance of ~50 Ω per phase (varies by manufacturer between 40 Ω and 100 Ω).

- **Per coil at 5V:** `I_coil = 5V / 50Ω ≈ 100 mA` (range: 50–125 mA; always verify with a multimeter on your exact units).
- **Half-step mode (worst-case 2 coils energized per motor):** `I_motor ≈ 200 mA` (up to ~250 mA peak).
- **Simultaneous load (all 3 motors active):**
  - 3× motors × 200 mA = **600 mA** typical (up to **750 mA** peak with 40 Ω coils).
- **If using higher-current 28BYJ-48 variants or stall/inrush headroom (2× safety factor):**
  - Recommended minimum external supply: **5V DC, 2.0 A regulated** (a **5V 3A** regulated PSU provides generous 3–4× headroom, cool operation, and covers future expansion).
- **Arduino + LCD + Buzzer (USB 5V rail):**
  - Arduino Uno R3: ~50 mA
  - 16×2 I2C LCD with backlight: ~25–40 mA
  - Piezo buzzer (when sounding): ~15–30 mA
  - Total logic rail: **~90–120 mA** (well within USB 500 mA limit).

### 3.3 Wiring & Safety Diagram

```text
  [Mac USB] ──────────────────> [Arduino Uno R3]
                                 │  │  │  │  │
                                 │  │  │  │  ├── A4 (SDA) / A5 (SCL) / 5V / GND ──> [16x2 I2C LCD]
                                 │  │  │  │  └── A0 / GND ──> [Piezo Buzzer (active/passive)]
                                 │  │  │  │
                                 │  │  │  └── D10..D13 ──> [ULN2003 #3 (Z)] ──> [28BYJ-48 Z]
                                 │  │  └───── D6..D9   ──> [ULN2003 #2 (Y)] ──> [28BYJ-48 Y]
                                 │  └──────── D2..D5   ──> [ULN2003 #1 (X)] ──> [28BYJ-48 X]
                                 │
                                 └─ GND ────────────┐
                                                    │  (COMMON GROUND ONLY — DO NOT connect
  [External Regulated 5V PSU]                       │   external 5V to Arduino 5V pin!)
     ├── +5V ──> [2A Fuse] ──> Distribution Bus ────┼──> ULN2003 #1 (+5V pin)
     │                                              ├──> ULN2003 #2 (+5V pin)
     │                                              └──> ULN2003 #3 (+5V pin)
     └── GND ───────────────────────────────────────┴──> Common GND Bus ──> ULN2003 #1,#2,#3 (GND)
```

### 3.4 Mandatory Electrical Safety Rules
1. **Common Ground:** Connect External PSU `GND` to Arduino `GND` and all three ULN2003 `GND` pins.
2. **NO Backfeeding:** Do **NOT** connect External PSU `+5V` to the Arduino `5V` pin while USB is plugged in.
3. **Inline Protection:** Place a **2A fast-blow fuse** (or PTC resettable fuse) on the External PSU `+5V` lead.
4. **Reverse Polarity / Decoupling:** Verify `+5V`/`GND` polarity with a multimeter before attaching ULN2003 boards. Add a **470–1000 µF (10V+) electrolytic capacitor** across the 5V motor distribution bus near the driver boards to suppress switching transients.
5. **De-energize When Idle:** Firmware automatically turns off all coils after idle timeout (`STEPPER_IDLE_DISABLE_MS = 2000`) to prevent overheating 28BYJ-48 windings.

---

## 4. Memory & Timer Constraints (ATmega328P)

- **Flash:** 32 KB total (~0.5–2 KB bootloader, ~30 KB usable).
- **SRAM:** 2 KB total (2048 bytes). All serial buffers, motion queue, and display strings are statically sized to avoid heap fragmentation (`String` class is **not** used in firmware).
- **Timers:**
  - `Timer0`: Arduino `millis()` / `micros()` (shared — **never** reconfigured).
  - `Timer1`: Free (reserved for optional passive piezo or future step ISR).
  - `Timer2`: Free (used by Arduino `tone()` only when `BUZZER_MODE_ACTIVE == 0`).
- **I2C Bus:** Standard 100 kHz hardware TWI via `Wire`. LCD refreshes are rate-limited (`LCD_REFRESH_INTERVAL_MS = 250`) and diff-based (only changed lines are written, zero continuous `lcd.clear()`).
