#ifndef GRBL_3STEPPER_CONFIG_H
#define GRBL_3STEPPER_CONFIG_H

#include <stdint.h>
#ifdef ARDUINO
#include <Arduino.h>
#else
#ifndef A0
#define A0 14
#endif
#ifndef A4
#define A4 18
#endif
#ifndef A5
#define A5 19
#endif
#endif

// Firmware identification
#define FIRMWARE_NAME "Grbl3Stepper"
#define FIRMWARE_VERSION "1.1h-3stepper"
#define SERIAL_BAUD_RATE 115200

// ---------------------------------------------------------------------------
// Pin Allocation (Arduino Uno R3 / ATmega328P)
// Preserves exact user-specified motor signal wiring.
// ---------------------------------------------------------------------------

// X-axis 28BYJ-48 via ULN2003 (horizontal / Bracket-Rail)
#define X_IN1_PIN 5
#define X_IN2_PIN 4
#define X_IN3_PIN 3
#define X_IN4_PIN 2

// Y-axis 28BYJ-48 via ULN2003 (vertical / Pen Movement)
#define Y_IN1_PIN 9
#define Y_IN2_PIN 8
#define Y_IN3_PIN 7
#define Y_IN4_PIN 6

// Z-axis 28BYJ-48 via ULN2003 (pen lift/lower — NO servo)
// Note: D13 has onboard buffered LED circuitry on Uno R3; see docs/HARDWARE_ARCHITECTURE.md
#define Z_IN1_PIN 13
#define Z_IN2_PIN 12
#define Z_IN3_PIN 11
#define Z_IN4_PIN 10

// 16x2 I2C LCD (hardware TWI)
#define LCD_SDA_PIN A4
#define LCD_SCL_PIN A5
#define LCD_COLS 16
#define LCD_ROWS 2
// Common I2C backpack addresses: 0x27 (PCF8574) or 0x3F (PCF8574A).
// Set LCD_I2C_AUTO_DETECT to 1 to probe 0x27 then 0x3F at startup.
// Set LCD_I2C_ENABLED to 1 ONLY after a 16x2 I2C LCD with pull-ups is wired to A4/A5.
// When 0, Wire.endTransmission() is skipped at startup so floating SDA/SCL cannot hang boot.
#ifndef LCD_I2C_ENABLED
#define LCD_I2C_ENABLED 1
#endif
#define LCD_I2C_AUTO_DETECT 1
#define LCD_I2C_PRIMARY_ADDR 0x27
#define LCD_I2C_SECONDARY_ADDR 0x3F
#define LCD_REFRESH_INTERVAL_MS 250UL

// Piezo buzzer (A0 as digital output; A1-A3 reserved)
#define BUZZER_PIN A0
#define BUZZER_ENABLED_DEFAULT 1
// 1 = active 5V buzzer (HIGH/LOW), 0 = passive piezo (tone() via Timer2)
#define BUZZER_MODE_ACTIVE 0
#define BUZZER_TONE_HZ 2200

// ---------------------------------------------------------------------------
// Motion & Calibration Defaults (conservative until physically calibrated)
// ---------------------------------------------------------------------------
#define DEFAULT_X_STEPS_PER_MM 80.0f
#define DEFAULT_Y_STEPS_PER_MM 80.0f
#define DEFAULT_Z_STEPS_PER_MM 80.0f

#define DEFAULT_X_MAX_RATE_MM_MIN 800.0f
#define DEFAULT_Y_MAX_RATE_MM_MIN 800.0f
#define DEFAULT_Z_MAX_RATE_MM_MIN 300.0f

#define DEFAULT_X_MAX_TRAVEL_MM 200.0f
#define DEFAULT_Y_MAX_TRAVEL_MM 200.0f
#define DEFAULT_Z_MIN_TRAVEL_MM -5.0f
#define DEFAULT_Z_MAX_TRAVEL_MM 15.0f

#define DEFAULT_PEN_UP_Z_MM 5.0f
#define DEFAULT_PEN_DOWN_Z_MM 0.0f

#define DEFAULT_FEED_RATE_MM_MIN 500.0f
#define DEFAULT_RAPID_RATE_MM_MIN 800.0f

// De-energize ULN2003 coils after idle period to avoid overheating 28BYJ-48
#define STEPPER_IDLE_DISABLE_MS 2000UL

// ---------------------------------------------------------------------------
// Buffer & Queue Limits (sized for ATmega328P 2 KB SRAM)
// ---------------------------------------------------------------------------
#define SERIAL_LINE_BUF_SIZE 80
#define MOTION_QUEUE_SIZE 4

// Motor safety lock: set to 0 for dry-run / simulation builds when no external
// 5V motor power supply is connected. Set to 1 ONLY after external 5V PSU is verified.
#ifndef MOTORS_POWERED_ENABLED
#define MOTORS_POWERED_ENABLED 1
#endif

#endif // GRBL_3STEPPER_CONFIG_H
