#include "gcode_controller.h"
#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef ARDUINO
#include <avr/pgmspace.h>
#include <stdlib.h>
static void formatFloat(char* out, size_t outSize, float val, uint8_t prec) {
    (void)outSize;
    dtostrf((double)val, 1, prec, out);
}
#else
#define PSTR(s) (s)
#define snprintf_P snprintf
static void formatFloat(char* out, size_t outSize, float val, uint8_t prec) {
    snprintf(out, outSize, "%.*f", (int)prec, (double)val);
}
#endif

GCodeController::GCodeController(MotionController& motion, DisplayManager& display, BuzzerManager& buzzer, SerialOutput& out)
    : _motion(motion),
      _display(display),
      _buzzer(buzzer),
      _out(out),
      _state(STATE_INITIALIZING),
      _absoluteMode(true),
      _connected(false),
      _dwellActive(false),
      _dwellStartMs(0),
      _dwellDurationMs(0),
      _feedRateMmMin(DEFAULT_FEED_RATE_MM_MIN),
      _lineLen(0),
      _lineOverflow(false) {
    _lineBuf[0] = '\0';
}

void GCodeController::begin(uint32_t nowMs) {
    _motion.begin();
    _buzzer.begin();
    _display.begin();
    _display.setState(DISP_STARTUP);
    _buzzer.trigger(BUZZ_STARTUP, nowMs);

    _state = STATE_IDLE;
    _out.println("Grbl " FIRMWARE_VERSION " ['$' for help]");
    _display.setState(DISP_READY);
}

void GCodeController::setConnected(bool connected) {
    _connected = connected;
    if (connected) {
        if (_state == STATE_IDLE) {
            _display.setState(DISP_CONNECTED);
        }
    } else {
        _display.setState(DISP_DISCONNECTED);
    }
}

void GCodeController::emitOk() {
    _out.println("ok");
}

void GCodeController::emitError(uint8_t code, uint32_t nowMs) {
    char msg[24];
    snprintf_P(msg, sizeof(msg), PSTR("error:%u"), (unsigned)code);
    _out.println(msg);
    _display.setState(DISP_ERROR);
    _buzzer.trigger(BUZZ_ERROR, nowMs);
}

void GCodeController::softReset(uint32_t nowMs) {
    _motion.emergencyStop();
    _dwellActive = false;
    _lineLen = 0;
    _lineOverflow = false;
    _absoluteMode = true;
    _state = STATE_IDLE;
    _display.setState(DISP_READY);
    _buzzer.trigger(BUZZ_READY, nowMs);
    _out.println("Grbl " FIRMWARE_VERSION " ['$' for help]");
}

void GCodeController::reportStatus() {
    float x = 0.0f, y = 0.0f, z = 0.0f;
    _motion.getPositionMm(x, y, z);

    const char* stateStr = "Idle";
    switch (_state) {
        case STATE_IDLE:  stateStr = "Idle";  break;
        case STATE_RUN:   stateStr = "Run";   break;
        case STATE_HOLD:  stateStr = "Hold:0"; break;
        case STATE_ALARM: stateStr = "Alarm"; break;
        default:          stateStr = "Idle";  break;
    }

    char sx[14], sy[14], sz[14];
    formatFloat(sx, sizeof(sx), x, 3);
    formatFloat(sy, sizeof(sy), y, 3);
    formatFloat(sz, sizeof(sz), z, 3);

    char msg[80];
    snprintf_P(msg, sizeof(msg), PSTR("<%s|MPos:%s,%s,%s|FS:%d,0>"),
               stateStr, sx, sy, sz, (int)_feedRateMmMin);
    _out.println(msg);
}

void GCodeController::reportSettings() {
    char msg[48];
    char valBuf[16];
    const MotionSettings& s = _motion.settings();
    formatFloat(valBuf, sizeof(valBuf), s.stepsPerMm[0], 3);
    snprintf_P(msg, sizeof(msg), PSTR("$100=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.stepsPerMm[1], 3);
    snprintf_P(msg, sizeof(msg), PSTR("$101=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.stepsPerMm[2], 3);
    snprintf_P(msg, sizeof(msg), PSTR("$102=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.maxRateMmMin[0], 1);
    snprintf_P(msg, sizeof(msg), PSTR("$110=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.maxRateMmMin[1], 1);
    snprintf_P(msg, sizeof(msg), PSTR("$111=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.maxRateMmMin[2], 1);
    snprintf_P(msg, sizeof(msg), PSTR("$112=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.maxTravelX, 1);
    snprintf_P(msg, sizeof(msg), PSTR("$130=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.maxTravelY, 1);
    snprintf_P(msg, sizeof(msg), PSTR("$131=%s"), valBuf); _out.println(msg);
    formatFloat(valBuf, sizeof(valBuf), s.maxTravelZ, 1);
    snprintf_P(msg, sizeof(msg), PSTR("$132=%s"), valBuf); _out.println(msg);
}

void GCodeController::handleChar(char c, uint32_t nowMs) {
    // Real-time GRBL control characters
    if (c == '?') {
        reportStatus();
        return;
    }
    if (c == '!') {
        if (_state == STATE_RUN) {
            _motion.pause();
            _state = STATE_HOLD;
            _display.setState(DISP_PAUSED);
            _buzzer.trigger(BUZZ_PAUSE, nowMs);
        }
        return;
    }
    if (c == '~') {
        if (_state == STATE_HOLD) {
            _motion.resume();
            _state = STATE_RUN;
            _display.setState(DISP_DRAWING);
            _buzzer.trigger(BUZZ_RESUME, nowMs);
        }
        return;
    }
    if (c == 0x18) { // Ctrl-X soft reset
        softReset(nowMs);
        return;
    }

    if (c == '\r' || c == '\n') {
        if (_lineOverflow) {
            _lineLen = 0;
            _lineOverflow = false;
            emitError(24, nowMs);
            return;
        }
        if (_lineLen > 0) {
            _lineBuf[_lineLen] = '\0';
            processLine(_lineBuf, nowMs);
            _lineLen = 0;
        }
        return;
    }

    if (_lineLen < SERIAL_LINE_BUF_SIZE - 1) {
        _lineBuf[_lineLen++] = c;
    } else {
        _lineOverflow = true;
    }
}

bool GCodeController::parseGCodeWord(const char* line, char letter, float& outValue) const {
    const char target = (char)toupper((unsigned char)letter);
    const char* p = line;
    while (*p != '\0') {
        if (*p == ';') break; // comment
        if (toupper((unsigned char)*p) == target) {
            char* endPtr = nullptr;
            float val = (float)strtod(p + 1, &endPtr);
            if (endPtr != p + 1) {
                outValue = val;
                return true;
            }
        }
        ++p;
    }
    return false;
}

void GCodeController::handleGrblSetting(const char* line) {
    if (strcmp(line, "$$") == 0) {
        reportSettings();
        emitOk();
        return;
    }
    if (strcmp(line, "$") == 0) {
        _out.println("[HLP:$$ $? $X G0 G1 G4 G21 G90 G91 G92 M2 M17 M18 M84 M114 M115 M117 M300]");
        emitOk();
        return;
    }
    if (strcmp(line, "$X") == 0) {
        _state = STATE_IDLE;
        _display.setState(DISP_READY);
        emitOk();
        return;
    }

    // Parse $num=value
    const char* eq = strchr(line, '=');
    if (eq && line[0] == '$') {
        int id = atoi(line + 1);
        float val = (float)strtod(eq + 1, nullptr);
        MotionSettings& s = _motion.settings();
        switch (id) {
            case 100: if (val > 0) s.stepsPerMm[0] = val; break;
            case 101: if (val > 0) s.stepsPerMm[1] = val; break;
            case 102: if (val > 0) s.stepsPerMm[2] = val; break;
            case 110: if (val > 0) s.maxRateMmMin[0] = val; break;
            case 111: if (val > 0) s.maxRateMmMin[1] = val; break;
            case 112: if (val > 0) s.maxRateMmMin[2] = val; break;
            case 130: if (val > 0) s.maxTravelX = val; break;
            case 131: if (val > 0) s.maxTravelY = val; break;
            case 132: if (val > 0) s.maxTravelZ = val; break;
            default:
                _out.println("error:3");
                return;
        }
        emitOk();
        return;
    }

    _out.println("error:3");
}

void GCodeController::processLine(const char* rawLine, uint32_t nowMs) {
    if (!rawLine) return;

    // Trim leading whitespace
    while (*rawLine == ' ' || *rawLine == '\t') {
        ++rawLine;
    }
    if (*rawLine == '\0' || *rawLine == ';') {
        return;
    }

    if (!_connected) {
        _connected = true;
    }

    if (rawLine[0] == '$') {
        handleGrblSetting(rawLine);
        return;
    }

    float gVal = -1.0f;
    float mVal = -1.0f;
    bool hasG = parseGCodeWord(rawLine, 'G', gVal);
    bool hasM = parseGCodeWord(rawLine, 'M', mVal);

    if (hasG) {
        int g = (int)gVal;
        if (g == 0 || g == 1) {
            float curX = 0.0f, curY = 0.0f, curZ = 0.0f;
            _motion.getPositionMm(curX, curY, curZ);
            float tx = curX, ty = curY, tz = curZ;
            float v = 0.0f;

            if (parseGCodeWord(rawLine, 'X', v)) tx = _absoluteMode ? v : (curX + v);
            if (parseGCodeWord(rawLine, 'Y', v)) ty = _absoluteMode ? v : (curY + v);
            if (parseGCodeWord(rawLine, 'Z', v)) tz = _absoluteMode ? v : (curZ + v);
            if (parseGCodeWord(rawLine, 'F', v)) {
                if (v <= 0.0f) {
                    emitError(22, nowMs);
                    return;
                }
                _feedRateMmMin = v;
            }

            if (!_motion.enqueueMove(tx, ty, tz, _feedRateMmMin, (g == 0))) {
                emitError(24, nowMs);
                return;
            }
            _state = STATE_RUN;
            _display.setState(DISP_DRAWING);
            emitOk();
            return;
        }
        if (g == 4) {
            float pSec = 0.0f;
            if (parseGCodeWord(rawLine, 'P', pSec) && pSec > 0.0f) {
                _dwellActive = true;
                _dwellStartMs = nowMs;
                _dwellDurationMs = (uint32_t)(pSec * 1000.0f);
            }
            emitOk();
            return;
        }
        if (g == 21) { // mm units
            emitOk();
            return;
        }
        if (g == 90) {
            _absoluteMode = true;
            emitOk();
            return;
        }
        if (g == 91) {
            _absoluteMode = false;
            emitOk();
            return;
        }
        if (g == 92) {
            float curX = 0.0f, curY = 0.0f, curZ = 0.0f;
            _motion.getPositionMm(curX, curY, curZ);
            float v = 0.0f;
            if (parseGCodeWord(rawLine, 'X', v)) curX = v;
            if (parseGCodeWord(rawLine, 'Y', v)) curY = v;
            if (parseGCodeWord(rawLine, 'Z', v)) curZ = v;
            _motion.setPositionMm(curX, curY, curZ);
            emitOk();
            return;
        }
        emitError(20, nowMs);
        return;
    }

    if (hasM) {
        int m = (int)mVal;
        if (m == 2 || m == 30) {
            _state = STATE_IDLE;
            _display.setState(DISP_COMPLETED);
            _buzzer.trigger(BUZZ_COMPLETED, nowMs);
            emitOk();
            return;
        }
        if (m == 17) {
            emitOk();
            return;
        }
        if (m == 18 || m == 84) {
            _motion.releaseAllMotors();
            emitOk();
            return;
        }
        if (m == 114) {
            reportStatus();
            emitOk();
            return;
        }
        if (m == 115) {
            _out.println("FIRMWARE_NAME:" FIRMWARE_NAME " VERSION:" FIRMWARE_VERSION);
            emitOk();
            return;
        }
        if (m == 117) {
            const char* msg = strstr(rawLine, "M117");
            if (msg) {
                msg += 4;
                while (*msg == ' ') ++msg;
                _display.setCustomMessage("PLOTTER STATUS", msg);
            }
            emitOk();
            return;
        }
        if (m == 300) {
            _buzzer.trigger(BUZZ_READY, nowMs);
            emitOk();
            return;
        }
        emitError(20, nowMs);
        return;
    }

    emitError(20, nowMs);
}

void GCodeController::update(uint32_t nowMs, uint32_t nowUs) {
    if (_dwellActive) {
        if ((uint32_t)(nowMs - _dwellStartMs) >= _dwellDurationMs) {
            _dwellActive = false;
        }
    } else {
        _motion.update(nowMs, nowUs);
    }

    if (_state == STATE_RUN && !_motion.isBusy() && !_dwellActive) {
        _state = STATE_IDLE;
    }

    _buzzer.update(nowMs);
    _display.update(nowMs);
}
