# GRBL Pen Plotter — Architecture, Hardware Strategy & Setup

## 1. Repository Selection & Audit

This project is forked from [`cncjs/cncjs`](https://github.com/cncjs/cncjs) (MIT License) into `master6264-bit/grbl-pen-plotter`.

### Candidate Comparison

| Candidate | Stack | License | Why Selected / Not Selected |
|---|---|---|---|
| **CNCjs** | Node.js, React, Electron | **MIT** | **Selected.** Permissive MIT license, mature GRBL 0.9/1.1 streaming (`GrblController`, character-counting `Sender`, `Feeder`), clean Socket.io decoupling between UI and serial I/O, built-in `grbl-simulator`, and Electron macOS arm64 + Windows packaging. |
| **gSender** | TypeScript, React, Electron | GPL-3.0 | Strong UI, but GPL-3.0 copyleft and heavily tailored to Sienci CNC routers (spindle/surfacing/rotary). |
| **Universal Gcode Sender (UGS)** | Java / NetBeans | GPL-3.0 | Reliable streaming, but NetBeans/Swing UI is difficult to transform into a modern minimal 2D vector drawing studio. |
| **bCNC** | Python / Tkinter | GPL-2.0 | Rich CAM features, but Tkinter UI is dated and lacks modern Apple Silicon desktop ergonomics. |
| **OpenBuilds CONTROL** | Node.js / Electron | GPL-3.0 | Tightly coupled to OpenBuilds hardware ecosystem and older MetroUI/jQuery patterns. |
| **Candle** | C++ / Qt | GPL-3.0 | Fast native sender, but lacks vector drawing/SVG/raster CAM pipeline and requires Qt cross-compilation. |

## 2. Hardware Compatibility Strategy

Target hardware configuration:
- **Controller:** Arduino Uno R3 (ATmega328P)
- **X / Y Axes:** Two 28BYJ-48 unipolar stepper motors driven by two ULN2003 driver boards
- **Pen Mechanism:** SG90-compatible RC servo
- **Connection:** USB serial at `115200` baud

### Why Stock GRBL Cannot Be Used Directly
1. **Unipolar vs. Step/Dir:** Stock GRBL outputs `STEP` + `DIR` pulses for bipolar drivers (A4988/DRV8825). Two 28BYJ-48 + ULN2003 boards require 4-phase unipolar coil sequencing (`IN1..IN4` per axis).
2. **Servo Pen Lift:** Stock GRBL does not drive an RC hobby servo out of the box for pen-up/pen-down.

### Compatible Firmware Forks
- **`ArcaEge/grbl-28byj-48-pen-plotter-servo`** (MIT, GRBL 1.1): Combines 28BYJ-48 unipolar stepping with Z-axis servo pen control (`Z > 0` = Pen Up, `Z <= 0` = Pen Down). Default pinout: X `D5,D4,D3,D2`, Y `A3,A2,A1,A0`, Servo `D11`.
- **`ruizivo/GRBL-28byj-48-Servo`** (GRBL 0.9j): Alternative unipolar + servo port.
- **`robottini/grbl-servo`**: GRBL 0.9i with `M3 S<angle>` / `M5` spindle-PWM servo control (for standard step/dir + servo setups).

To keep the application hardware-agnostic, pen control is abstracted behind `ControllerProfile` (`src/app/plotter/profiles/ControllerProfile.js`).

## 3. Modular Architecture

```
src/
├── app/
│   ├── plotter/
│   │   ├── profiles/ControllerProfile.js   # Z-axis & PWM servo profiles + hardware notes
│   │   ├── drawing/
│   │   │   ├── Geometry.js                 # Vector math, Bezier flattening, RDP simplification
│   │   │   ├── TextToPath.js               # Single-line vector stroke font
│   │   │   ├── DocumentModel.js            # Document state, shapes, transforms, alignment
│   │   │   └── CommandHistory.js           # Undo/redo stack
│   │   ├── importers/
│   │   │   ├── SvgImporter.js              # SVG XML parser + transform + source preservation
│   │   │   └── RasterTracer.js             # Threshold-based PNG/JPG contour tracer
│   │   ├── gcode/
│   │   │   ├── PathOptimizer.js            # Nearest-neighbor + reversal TSP, collinear merge
│   │   │   ├── GCodeGenerator.js           # Profile-aware G-code emitter + stats
│   │   │   └── GCodeParser.js              # Segment parser for preview & playback
│   │   └── project/ProjectSerializer.js    # .gpp.json format, autosave, SVG/CSV export
│   └── containers/Plotter/
│       ├── plotter.css                     # Graphite/black/grey design tokens
│       ├── PlotterStudio.jsx               # Main workspace coordinator
│       ├── DrawingCanvas.jsx               # Interactive 2D vector canvas
│       ├── PlotPreviewCanvas.jsx           # G-code previewer + step-by-step playback
│       └── InspectorPanel.jsx              # Properties, Plot/G-code, Control, Device/Logs
└── server/
    ├── lib/SimulatedSerialConnection.js    # In-process GRBL simulator implementing SerialConnection
    ├── controllers/Grbl/GrblController.js  # Shared streaming, acks, buffer management
    └── services/cncengine/CNCEngine.js     # Registers sim://grbl-pen-plotter alongside USB ports
```

## 4. Development, Testing & Builds

```bash
# Install dependencies
yarn install

# Run full test suite (1,206 tests across 58 suites)
yarn test

# Build production bundle (server + web/electron frontend)
yarn build-prod

# Launch Electron desktop app locally (after build-prod)
yarn start-electron

# Package macOS Apple Silicon (.dmg)
yarn build:macos-arm64

# Package Windows x64 (.exe NSIS installer)
yarn build:windows-x64
```

## 5. Outstanding Hardware Integration Requirements (Deferred Phase)

Before connecting and plotting on the physical Arduino Uno R3:
1. **Flash Firmware:** Compile and flash `ArcaEge/grbl-28byj-48-pen-plotter-servo` (or `ruizivo/GRBL-28byj-48-Servo`) to the Arduino Uno R3. Verify `config.h` kinematics (Cartesian vs. CoreXY) matches your mechanical frame.
2. **External 5V Power Supply:** Power both ULN2003 driver boards and the SG90 servo from an external regulated 5V PSU with **common GND** to the Arduino Uno (do not draw motor/servo current from the Uno's onboard 5V regulator).
3. **Verify Pinout:** Confirm X (`D5..D2`), Y (`A3..A0`), and Servo (`D11`) wiring against `cpu_map.h`.
4. **Calibrate Steps/mm & Travel:** Connect at `115200` baud, run `$$`, and calibrate `$100` (X steps/mm) and `$101` (Y steps/mm) for the 28BYJ-48 gear ratio and drive mechanism, plus `$110`/`$111` max rates and `$130`/`$131` bed limits.
5. **Tune Servo Endpoints:** Adjust `PEN_SERVO_UP` and `PEN_SERVO_DOWN` in `spindle_control.c` so the SG90 does not bind mechanically at either endpoint.
