#ifndef GRBL_3STEPPER_GCODE_CONTROLLER_H
#define GRBL_3STEPPER_GCODE_CONTROLLER_H

#include <stdint.h>
#include "config.h"
#include "motion.h"
#include "display_manager.h"
#include "buzzer_manager.h"

class SerialOutput {
public:
    virtual ~SerialOutput() {}
    virtual void println(const char* s) = 0;
};

class GCodeController {
public:
    GCodeController(MotionController& motion, DisplayManager& display, BuzzerManager& buzzer, SerialOutput& out);

    void begin(uint32_t nowMs);
    void handleChar(char c, uint32_t nowMs);
    void processLine(const char* rawLine, uint32_t nowMs);
    void update(uint32_t nowMs, uint32_t nowUs);

    void reportStatus();
    void reportSettings();
    void softReset(uint32_t nowMs);

    ControllerState state() const { return _state; }
    bool isAbsoluteMode() const { return _absoluteMode; }
    float activeFeedRate() const { return _feedRateMmMin; }
    bool isConnected() const { return _connected; }
    bool isWaitingForQueue() const { return _pendingOk; }
    void setConnected(bool connected);

private:
    bool parseGCodeWord(const char* line, char letter, float& outValue) const;
    void handleGrblSetting(const char* line);
    void emitError(uint8_t code, uint32_t nowMs);
    void emitOk();

    MotionController& _motion;
    DisplayManager& _display;
    BuzzerManager& _buzzer;
    SerialOutput& _out;

    ControllerState _state;
    bool _absoluteMode;
    bool _connected;
    bool _dwellActive;
    uint32_t _dwellStartMs;
    uint32_t _dwellDurationMs;
    float _feedRateMmMin;

    char _lineBuf[SERIAL_LINE_BUF_SIZE];
    uint8_t _lineLen;
    bool _lineOverflow;
    bool _pendingOk;
    bool _programEndPending;
};

#endif // GRBL_3STEPPER_GCODE_CONTROLLER_H
