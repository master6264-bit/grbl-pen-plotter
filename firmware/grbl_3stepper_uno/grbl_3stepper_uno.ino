/**
 * GRBL-Compatible Three-Stepper Pen Plotter Firmware
 * Target: Arduino Uno R3 (ATmega328P)
 *
 * Hardware:
 *   - X-axis: 28BYJ-48 + ULN2003 on D2, D3, D4, D5
 *   - Y-axis: 28BYJ-48 + ULN2003 on D6, D7, D8, D9
 *   - Z-axis: 28BYJ-48 + ULN2003 on D10, D11, D12, D13 (pen lift/lower)
 *   - LCD:    16x2 I2C (auto-detects 0x27 / 0x3F on A4 SDA, A5 SCL)
 *   - Buzzer: Piezo buzzer on A0 (active or passive configurable in config.h)
 *
 * SAFETY:
 *   MOTORS_POWERED_ENABLED defaults to 0 in config.h so motor outputs remain LOW
 *   until an external regulated 5V motor power supply with common GND is verified.
 */

#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

#include "config.h"
#include "motion.h"
#include "display_manager.h"
#include "buzzer_manager.h"
#include "gcode_controller.h"

class ArduinoSerialOutput : public SerialOutput {
public:
    void println(const char* s) override {
        Serial.println(s);
    }
};

// AVR-libc does not ship <new>; provide minimal placement-new for zero-heap LCD init.
inline void* operator new(size_t, void* ptr) noexcept { return ptr; }

class I2CLcdBackend : public DisplayBackend {
public:
    I2CLcdBackend() : _lcd(nullptr), _initialized(false) {}

    bool probe(uint8_t address) override {
#if !LCD_I2C_ENABLED
        (void)address;
        return false;
#else
        Wire.beginTransmission(address);
        uint8_t err = Wire.endTransmission();
#if defined(WIRE_HAS_TIMEOUT)
        if (Wire.getWireTimeoutFlag()) {
            Wire.clearWireTimeoutFlag();
            return false;
        }
#endif
        return (err == 0);
#endif
    }

    bool init(uint8_t address) override {
        // Static placement-new avoids heap allocation and non-virtual delete warnings.
        static uint8_t lcdStorage[sizeof(LiquidCrystal_I2C)];
        _lcd = new (lcdStorage) LiquidCrystal_I2C(address, LCD_COLS, LCD_ROWS);
        _lcd->init();
        _lcd->backlight();
        _initialized = true;
        return true;
    }

    void writeLine(uint8_t row, const char* text16) override {
        if (!_initialized || !_lcd || row >= LCD_ROWS || !text16) {
            return;
        }
        _lcd->setCursor(0, row);
        _lcd->print(text16);
    }

private:
    LiquidCrystal_I2C* _lcd;
    bool _initialized;
};

static ArduinoSerialOutput g_serialOut;
static I2CLcdBackend g_lcdBackend;
static MotionController g_motion;
static DisplayManager g_display(&g_lcdBackend);
static BuzzerManager g_buzzer(BUZZER_PIN, BUZZER_MODE_ACTIVE != 0);
static GCodeController g_controller(g_motion, g_display, g_buzzer, g_serialOut);

void setup() {
    Serial.begin(SERIAL_BAUD_RATE);
#if LCD_I2C_ENABLED
    Wire.begin();
#if defined(WIRE_HAS_TIMEOUT)
    Wire.setWireTimeout(3000 /* us */, true /* reset_on_timeout */);
#endif
#endif
    g_controller.begin(millis());
}

void loop() {
    uint32_t nowMs = millis();
    uint32_t nowUs = micros();

    while (Serial.available() > 0) {
        if (g_controller.isWaitingForQueue()) {
            int next = Serial.peek();
            if (next != '?' && next != '!' && next != '~' && next != 0x18) {
                break;
            }
        }
        char c = (char)Serial.read();
        g_controller.handleChar(c, nowMs);
    }

    g_controller.update(nowMs, nowUs);
}
