# Arduino Uno Toolchain Setup & Build Guide

**Host:** macOS 27.4 (`arm64`)  
**Target Board:** Arduino Uno R3 (`arduino:avr:uno`, ATmega328P)  
**Verified Port:** `/dev/cu.usbmodem1201` (115200 baud)

## 1. Installed Toolchain & Library Versions

| Component | Version | Source |
|---|---|---|
| `arduino-cli` | `1.6.1` | Homebrew (`brew install arduino-cli`) |
| `arduino:avr` core | `1.8.8` | Official Arduino AVR platform |
| `Wire` | `1.0` | Bundled with `arduino:avr@1.8.8` |
| `LiquidCrystal_I2C` | `2.0.0` | User library (`/Users/angadsingh/Documents/Arduino/libraries/LiquidCrystal_I2C`) |

## 2. Reproducible Setup Commands

```bash
brew install arduino-cli
arduino-cli core update-index
arduino-cli core install arduino:avr
arduino-cli board list
```

## 3. Compile Firmware (Safety Lock Active)

```bash
cd /Users/angadsingh/Developer/grbl-pen-plotter
arduino-cli compile \
  --fqbn arduino:avr:uno \
  --warnings all \
  --output-dir firmware/grbl_3stepper_uno/build \
  firmware/grbl_3stepper_uno
```

## 4. Upload Firmware (Motors Unpowered)

```bash
arduino-cli upload \
  -p /dev/cu.usbmodem1201 \
  --fqbn arduino:avr:uno \
  --input-dir firmware/grbl_3stepper_uno/build
```

> [!CAUTION]
> Keep `MOTORS_POWERED_ENABLED` set to `0` in `firmware/grbl_3stepper_uno/config.h` until an external regulated 5V motor power supply (2A min, 3A recommended) with common ground is wired and verified with a multimeter.
