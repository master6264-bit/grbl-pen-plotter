#include "display_manager.h"
#include <stdio.h>
#include <string.h>

DisplayManager::DisplayManager(DisplayBackend* backend)
    : _backend(backend),
      _available(false),
      _address(0),
      _state(DISP_STARTUP),
      _progressPct(-1),
      _hasCustom(false),
      _dirty(true),
      _lastRefreshMs(0),
      _refreshCount(0) {
    memset(_pendingLine0, ' ', LCD_COLS);
    _pendingLine0[LCD_COLS] = '\0';
    memset(_pendingLine1, ' ', LCD_COLS);
    _pendingLine1[LCD_COLS] = '\0';
    _lastLine0[0] = '\0';
    _lastLine1[0] = '\0';
    rebuildLines();
}

bool DisplayManager::begin() {
    _available = false;
    _address = 0;

    if (!_backend) {
        return false;
    }

#if LCD_I2C_AUTO_DETECT
    if (_backend->probe(LCD_I2C_PRIMARY_ADDR)) {
        _address = LCD_I2C_PRIMARY_ADDR;
    } else if (_backend->probe(LCD_I2C_SECONDARY_ADDR)) {
        _address = LCD_I2C_SECONDARY_ADDR;
    }
#else
    if (_backend->probe(LCD_I2C_PRIMARY_ADDR)) {
        _address = LCD_I2C_PRIMARY_ADDR;
    }
#endif

    if (_address == 0) {
        // LCD absent: controller keeps running without crashing.
        return false;
    }

    if (!_backend->init(_address)) {
        _address = 0;
        return false;
    }

    _available = true;
    _dirty = true;
    return true;
}

void DisplayManager::formatLine(char out[LCD_COLS + 1], const char* src) {
    uint8_t i = 0;
    if (src) {
        for (; i < LCD_COLS && src[i] != '\0'; ++i) {
            out[i] = src[i];
        }
    }
    for (; i < LCD_COLS; ++i) {
        out[i] = ' ';
    }
    out[LCD_COLS] = '\0';
}

void DisplayManager::rebuildLines() {
    if (_hasCustom) {
        return;
    }
    char buf1[LCD_COLS + 1];
    switch (_state) {
        case DISP_STARTUP:
            formatLine(_pendingLine0, "GRBL PLOTTER");
            formatLine(_pendingLine1, "Initializing...");
            break;
        case DISP_READY:
            formatLine(_pendingLine0, "GRBL PLOTTER");
            formatLine(_pendingLine1, "Ready");
            break;
        case DISP_CONNECTED:
            formatLine(_pendingLine0, "Controller Ready");
            formatLine(_pendingLine1, "Connected");
            break;
        case DISP_DRAWING:
            formatLine(_pendingLine0, "PLOTTING...");
            if (_progressPct >= 0 && _progressPct <= 100) {
                snprintf(buf1, sizeof(buf1), "Progress: %d%%", (int)_progressPct);
                formatLine(_pendingLine1, buf1);
            } else {
                formatLine(_pendingLine1, "Running...");
            }
            break;
        case DISP_PAUSED:
            formatLine(_pendingLine0, "PLOT PAUSED");
            formatLine(_pendingLine1, "Resume Available");
            break;
        case DISP_COMPLETED:
            formatLine(_pendingLine0, "DRAWING COMPLETE");
            formatLine(_pendingLine1, "Plot finished!");
            break;
        case DISP_ERROR:
            formatLine(_pendingLine0, "PLOTTER ERROR");
            formatLine(_pendingLine1, "Check Controller");
            break;
        case DISP_DISCONNECTED:
            formatLine(_pendingLine0, "USB DISCONNECTED");
            formatLine(_pendingLine1, "Waiting...");
            break;
    }
}

void DisplayManager::setState(DisplayState state, int8_t progressPct) {
    if (_state == state && _progressPct == progressPct && !_hasCustom) {
        return;
    }
    _state = state;
    _progressPct = progressPct;
    _hasCustom = false;
    rebuildLines();
    _dirty = true;
}

void DisplayManager::setCustomMessage(const char* line1, const char* line2) {
    formatLine(_pendingLine0, line1);
    formatLine(_pendingLine1, line2);
    _hasCustom = true;
    _dirty = true;
}

void DisplayManager::update(uint32_t nowMs) {
    if (!_available || !_backend || !_dirty) {
        return;
    }
    if ((uint32_t)(nowMs - _lastRefreshMs) < LCD_REFRESH_INTERVAL_MS && _refreshCount > 0) {
        return;
    }
    _lastRefreshMs = nowMs;
    _dirty = false;

    if (strncmp(_pendingLine0, _lastLine0, LCD_COLS) != 0) {
        _backend->writeLine(0, _pendingLine0);
        memcpy(_lastLine0, _pendingLine0, LCD_COLS + 1);
    }
    if (strncmp(_pendingLine1, _lastLine1, LCD_COLS) != 0) {
        _backend->writeLine(1, _pendingLine1);
        memcpy(_lastLine1, _pendingLine1, LCD_COLS + 1);
    }
    ++_refreshCount;
}
