#ifndef GRBL_3STEPPER_BUZZER_MANAGER_H
#define GRBL_3STEPPER_BUZZER_MANAGER_H

#include <stdint.h>
#include "config.h"

enum BuzzerEvent : uint8_t {
    BUZZ_NONE = 0,
    BUZZ_STARTUP,
    BUZZ_READY,
    BUZZ_COMPLETED,
    BUZZ_ERROR,
    BUZZ_PAUSE,
    BUZZ_RESUME
};

struct BuzzerPulse {
    uint16_t onMs;
    uint16_t offMs;
};

class BuzzerManager {
public:
    BuzzerManager(uint8_t pin = BUZZER_PIN, bool activeMode = (BUZZER_MODE_ACTIVE != 0));

    void begin();
    void setEnabled(bool enabled);
    bool isEnabled() const { return _enabled; }
    bool isPlaying() const { return _playing; }
    BuzzerEvent activeEvent() const { return _activeEvent; }
    uint8_t pin() const { return _pin; }
    bool outputState() const { return _outputOn; }

    bool trigger(BuzzerEvent event, uint32_t nowMs);
    void update(uint32_t nowMs);
    void stop();

private:
    void setOutput(bool on);

    uint8_t _pin;
    bool _activeMode;
    bool _enabled;
    bool _playing;
    bool _outputOn;
    bool _inOnPhase;
    BuzzerEvent _activeEvent;
    uint8_t _stepIndex;
    uint8_t _stepCount;
    uint32_t _phaseStartMs;
    const BuzzerPulse* _pattern;
};

#endif // GRBL_3STEPPER_BUZZER_MANAGER_H
