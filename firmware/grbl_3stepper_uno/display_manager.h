#ifndef GRBL_3STEPPER_DISPLAY_MANAGER_H
#define GRBL_3STEPPER_DISPLAY_MANAGER_H

#include <stdint.h>
#include "config.h"

enum DisplayState : uint8_t {
    DISP_STARTUP = 0,
    DISP_READY,
    DISP_CONNECTED,
    DISP_DRAWING,
    DISP_PAUSED,
    DISP_COMPLETED,
    DISP_ERROR,
    DISP_DISCONNECTED
};

class DisplayBackend {
public:
    virtual ~DisplayBackend() {}
    virtual bool probe(uint8_t address) = 0;
    virtual bool init(uint8_t address) = 0;
    virtual void writeLine(uint8_t row, const char* text16) = 0;
};

class DisplayManager {
public:
    explicit DisplayManager(DisplayBackend* backend = nullptr);

    bool begin();
    bool isAvailable() const { return _available; }
    uint8_t i2cAddress() const { return _address; }
    DisplayState state() const { return _state; }

    void setState(DisplayState state, int8_t progressPct = -1);
    void setCustomMessage(const char* line1, const char* line2);
    void update(uint32_t nowMs);

    const char* line0() const { return _pendingLine0; }
    const char* line1() const { return _pendingLine1; }
    uint32_t refreshCount() const { return _refreshCount; }

private:
    void formatLine(char out[LCD_COLS + 1], const char* src);
    void rebuildLines();

    DisplayBackend* _backend;
    bool _available;
    uint8_t _address;
    DisplayState _state;
    int8_t _progressPct;
    bool _hasCustom;
    bool _dirty;
    uint32_t _lastRefreshMs;
    uint32_t _refreshCount;

    char _pendingLine0[LCD_COLS + 1];
    char _pendingLine1[LCD_COLS + 1];
    char _lastLine0[LCD_COLS + 1];
    char _lastLine1[LCD_COLS + 1];
};

#endif // GRBL_3STEPPER_DISPLAY_MANAGER_H
