#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

#include "../config.h"
#include "../motion.h"
#include "../display_manager.h"
#include "../buzzer_manager.h"
#include "../gcode_controller.h"

// Minimal Arduino GPIO / tone stubs for host-side verification
static uint8_t g_pinVal[32] = {0};
static uint8_t g_pinMode[32] = {0};
static unsigned int g_lastToneHz = 0;

void pinMode(uint8_t pin, uint8_t mode) {
    if (pin < 32) g_pinMode[pin] = mode;
}

void digitalWrite(uint8_t pin, uint8_t val) {
    if (pin < 32) g_pinVal[pin] = val;
}

void tone(uint8_t pin, unsigned int freq) {
    (void)pin;
    g_lastToneHz = freq;
}

void noTone(uint8_t pin) {
    (void)pin;
    g_lastToneHz = 0;
}

class MockDisplayBackend : public DisplayBackend {
public:
    bool present0x27 = true;
    bool present0x3F = false;
    uint8_t initAddr = 0;
    std::string rows[2];
    int writeCalls = 0;

    bool probe(uint8_t address) override {
        if (address == 0x27) return present0x27;
        if (address == 0x3F) return present0x3F;
        return false;
    }

    bool init(uint8_t address) override {
        initAddr = address;
        return true;
    }

    void writeLine(uint8_t row, const char* text16) override {
        if (row < 2) {
            rows[row] = text16;
            ++writeCalls;
        }
    }
};

class MockSerialOutput : public SerialOutput {
public:
    std::vector<std::string> lines;
    void println(const char* s) override {
        lines.emplace_back(s);
    }
    void clear() { lines.clear(); }
    bool contains(const char* substr) const {
        for (const auto& l : lines) {
            if (l.find(substr) != std::string::npos) return true;
        }
        return false;
    }
};

static int g_passed = 0;
#define CHECK(cond, msg) do { \
    if (!(cond)) { \
        std::fprintf(stderr, "FAIL: %s (line %d)\n", msg, __LINE__); \
        return 1; \
    } \
    ++g_passed; \
} while (0)

int main() {
    // 1. Verify pin assignments match user specification
    {
        MotionController m;
        CHECK(m.motorX().pin(0) == 2 && m.motorX().pin(1) == 3 && m.motorX().pin(2) == 4 && m.motorX().pin(3) == 5,
              "X motor pins must be D2,D3,D4,D5");
        CHECK(m.motorY().pin(0) == 6 && m.motorY().pin(1) == 7 && m.motorY().pin(2) == 8 && m.motorY().pin(3) == 9,
              "Y motor pins must be D6,D7,D8,D9");
        CHECK(m.motorZ().pin(0) == 10 && m.motorZ().pin(1) == 11 && m.motorZ().pin(2) == 12 && m.motorZ().pin(3) == 13,
              "Z motor pins must be D10,D11,D12,D13");
        CHECK(LCD_I2C_PRIMARY_ADDR == 0x27 && LCD_I2C_SECONDARY_ADDR == 0x3F,
              "LCD I2C candidate addresses must be 0x27 and 0x3F");
        CHECK(MOTORS_POWERED_ENABLED == 0,
              "MOTORS_POWERED_ENABLED must default to 0 for electrical safety");
    }

    // 2. Verify ULN2003 half-step phase sequencing & safety lock
    {
        UnipolarStepper s(2, 3, 4, 5);
        s.begin();
        CHECK(!s.isEnergized(), "Stepper starts de-energized");
        s.stepDirection(1);
        CHECK(s.phaseIndex() == 1 && s.isEnergized(), "Forward step advances phase");
        // Safety lock keeps physical GPIO LOW when MOTORS_POWERED_ENABLED == 0
        CHECK(g_pinVal[2] == 0 && g_pinVal[3] == 0 && g_pinVal[4] == 0 && g_pinVal[5] == 0,
              "GPIO outputs remain LOW while motor safety lock is active");
        s.stepDirection(-1);
        CHECK(s.phaseIndex() == 0, "Reverse step decrements phase");
        s.release();
        CHECK(!s.isEnergized() && s.coilState() == 0, "Release clears coil mask");
    }

    // 3. Verify coordinated X/Y diagonal motion & independent Z-axis pen movement
    {
        MotionController m;
        m.begin();
        CHECK(m.enqueueMove(10.0f, 5.0f, 5.0f, 600.0f, false), "Enqueue coordinated XYZ move");
        uint32_t tUs = 0;
        uint32_t tMs = 0;
        for (int i = 0; i < 5000 && m.isBusy(); ++i) {
            tUs += 1000;
            tMs = tUs / 1000;
            m.update(tMs, tUs);
        }
        float x = 0, y = 0, z = 0;
        m.getPositionMm(x, y, z);
        CHECK(!m.isBusy(), "Motion completes");
        CHECK(std::fabs(x - 10.0f) < 0.02f && std::fabs(y - 5.0f) < 0.02f && std::fabs(z - 5.0f) < 0.02f,
              "Coordinated X/Y/Z target reached accurately");
        CHECK(m.completedBlocks() == 1, "Completed block counter increments");
    }

    // 4. Verify LCD auto-detect (0x27, 0x3F) and absent-LCD fallback
    {
        MockDisplayBackend lcd;
        lcd.present0x27 = false;
        lcd.present0x3F = true;
        DisplayManager disp(&lcd);
        CHECK(disp.begin() && disp.isAvailable() && disp.i2cAddress() == 0x3F,
              "LCD auto-detects fallback address 0x3F");
        disp.setState(DISP_DRAWING, 65);
        disp.update(0);
        CHECK(lcd.rows[0].find("PLOTTING") != std::string::npos, "LCD line 0 shows PLOTTING");
        CHECK(lcd.rows[1].find("65%") != std::string::npos, "LCD line 1 shows progress 65%");
        int before = lcd.writeCalls;
        disp.update(10); // within refresh interval & not dirty
        CHECK(lcd.writeCalls == before, "LCD avoids redundant I2C writes");

        // Absent LCD must not crash
        lcd.present0x27 = false;
        lcd.present0x3F = false;
        DisplayManager absent(&lcd);
        CHECK(!absent.begin() && !absent.isAvailable(), "Absent LCD handled gracefully");
        absent.setState(DISP_READY);
        absent.update(500); // safe no-op
    }

    // 5. Verify non-blocking buzzer patterns & overlap prevention
    {
        BuzzerManager buz(A0, true);
        buz.begin();
        CHECK(buz.trigger(BUZZ_COMPLETED, 0), "Trigger 3-beep completion pattern");
        CHECK(buz.isPlaying() && buz.outputState(), "Buzzer starts ON");
        CHECK(!buz.trigger(BUZZ_PAUSE, 10), "Non-error event cannot overlap active pattern");
        // Advance through 3 pulses (90ms on, 90ms off, 90ms on, 90ms off, 90ms on)
        for (uint32_t t = 0; t <= 500; t += 10) {
            buz.update(t);
        }
        CHECK(!buz.isPlaying() && !buz.outputState(), "Completion pattern ends cleanly");

        // Error overrides active pattern
        CHECK(buz.trigger(BUZZ_STARTUP, 1000), "Trigger startup beep");
        CHECK(buz.trigger(BUZZ_ERROR, 1010), "Error overrides active beep");
        CHECK(buz.activeEvent() == BUZZ_ERROR, "Active event is BUZZ_ERROR");
        buz.stop();
        CHECK(!buz.isPlaying(), "Buzzer stops cleanly");
    }

    // 6. Verify GCodeController serial protocol, G90/G91, pause/resume, reset, M2, errors
    {
        MockDisplayBackend lcd;
        MockSerialOutput ser;
        MotionController motion;
        DisplayManager disp(&lcd);
        BuzzerManager buz(A0, true);
        GCodeController ctrl(motion, disp, buz, ser);

        ctrl.begin(0);
        CHECK(ser.contains("Grbl 1.1h-3stepper"), "Startup banner emitted");
        CHECK(disp.state() == DISP_READY, "LCD transitions to READY after startup");

        ser.clear();
        ctrl.processLine("G90", 10);
        CHECK(ctrl.isAbsoluteMode() && ser.contains("ok"), "G90 sets absolute mode");

        ser.clear();
        ctrl.processLine("G0 Z5", 20);
        CHECK(ser.contains("ok"), "G0 Z5 pen-up accepted");

        ser.clear();
        ctrl.processLine("G1 X12.5 Y7.5 F400", 30);
        CHECK(ser.contains("ok") && disp.state() == DISP_DRAWING, "G1 starts drawing state");

        ser.clear();
        ctrl.handleChar('!', 40);
        CHECK(ctrl.state() == STATE_HOLD && disp.state() == DISP_PAUSED, "Feed hold pauses and updates LCD");

        ctrl.handleChar('~', 50);
        CHECK(ctrl.state() == STATE_RUN && disp.state() == DISP_DRAWING, "Resume restarts and updates LCD");

        ser.clear();
        ctrl.handleChar('?', 60);
        CHECK(ser.contains("<Run|MPos:"), "Status query reports state and MPos");

        ser.clear();
        ctrl.processLine("G99", 70);
        CHECK(ser.contains("error:20") && disp.state() == DISP_ERROR, "Unsupported command emits error:20");

        ser.clear();
        ctrl.handleChar(0x18, 80); // Ctrl-X soft reset
        CHECK(ctrl.state() == STATE_IDLE && !motion.isBusy(), "Soft reset stops motion and returns to IDLE");

        ser.clear();
        ctrl.update(700, 700000); // let error/ready beep finish
        ctrl.processLine("M2", 710);
        CHECK(disp.state() == DISP_COMPLETED && buz.activeEvent() == BUZZ_COMPLETED, "M2 triggers completion LCD and buzzer");
    }

    // Report static object sizes (SRAM budget indicator)
    std::printf("PASS: %d firmware checks succeeded.\n", g_passed);
    std::printf("Static SRAM object footprint (host 64-bit, AVR will be smaller):\n");
    std::printf("  MotionController: %zu bytes\n", sizeof(MotionController));
    std::printf("  DisplayManager:   %zu bytes\n", sizeof(DisplayManager));
    std::printf("  BuzzerManager:    %zu bytes\n", sizeof(BuzzerManager));
    std::printf("  GCodeController:  %zu bytes\n", sizeof(GCodeController));
    return 0;
}
