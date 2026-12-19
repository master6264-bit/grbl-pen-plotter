#include "buzzer_manager.h"

#ifdef ARDUINO
#include <Arduino.h>
#else
extern void pinMode(uint8_t pin, uint8_t mode);
extern void digitalWrite(uint8_t pin, uint8_t val);
extern void tone(uint8_t pin, unsigned int freq);
extern void noTone(uint8_t pin);
#ifndef OUTPUT
#define OUTPUT 1
#endif
#ifndef LOW
#define LOW 0
#endif
#ifndef HIGH
#define HIGH 1
#endif
#endif

static const BuzzerPulse PATTERN_STARTUP[]   = { { 100, 0 } };
static const BuzzerPulse PATTERN_READY[]     = { { 60, 0 } };
static const BuzzerPulse PATTERN_COMPLETED[] = { { 90, 90 }, { 90, 90 }, { 90, 0 } };
static const BuzzerPulse PATTERN_ERROR[]     = { { 500, 0 } };
static const BuzzerPulse PATTERN_PAUSE[]     = { { 80, 80 }, { 80, 0 } };
static const BuzzerPulse PATTERN_RESUME[]    = { { 80, 0 } };

BuzzerManager::BuzzerManager(uint8_t pin, bool activeMode)
    : _pin(pin),
      _activeMode(activeMode),
      _enabled(BUZZER_ENABLED_DEFAULT != 0),
      _playing(false),
      _outputOn(false),
      _inOnPhase(false),
      _activeEvent(BUZZ_NONE),
      _stepIndex(0),
      _stepCount(0),
      _phaseStartMs(0),
      _pattern(nullptr) {}

void BuzzerManager::begin() {
    pinMode(_pin, OUTPUT);
    setOutput(false);
}

void BuzzerManager::setEnabled(bool enabled) {
    _enabled = enabled;
    if (!enabled) {
        stop();
    }
}

void BuzzerManager::setOutput(bool on) {
    _outputOn = on;
    if (_activeMode) {
        digitalWrite(_pin, on ? HIGH : LOW);
    } else {
        if (on) {
            tone(_pin, BUZZER_TONE_HZ);
        } else {
            noTone(_pin);
        }
    }
}

bool BuzzerManager::trigger(BuzzerEvent event, uint32_t nowMs) {
    if (!_enabled || event == BUZZ_NONE) {
        return false;
    }

    // Prevent overlapping notifications (except errors, which always override).
    if (_playing && event != BUZZ_ERROR) {
        return false;
    }

    switch (event) {
        case BUZZ_STARTUP:
            _pattern = PATTERN_STARTUP;
            _stepCount = (uint8_t)(sizeof(PATTERN_STARTUP) / sizeof(BuzzerPulse));
            break;
        case BUZZ_READY:
            _pattern = PATTERN_READY;
            _stepCount = (uint8_t)(sizeof(PATTERN_READY) / sizeof(BuzzerPulse));
            break;
        case BUZZ_COMPLETED:
            _pattern = PATTERN_COMPLETED;
            _stepCount = (uint8_t)(sizeof(PATTERN_COMPLETED) / sizeof(BuzzerPulse));
            break;
        case BUZZ_ERROR:
            _pattern = PATTERN_ERROR;
            _stepCount = (uint8_t)(sizeof(PATTERN_ERROR) / sizeof(BuzzerPulse));
            break;
        case BUZZ_PAUSE:
            _pattern = PATTERN_PAUSE;
            _stepCount = (uint8_t)(sizeof(PATTERN_PAUSE) / sizeof(BuzzerPulse));
            break;
        case BUZZ_RESUME:
            _pattern = PATTERN_RESUME;
            _stepCount = (uint8_t)(sizeof(PATTERN_RESUME) / sizeof(BuzzerPulse));
            break;
        default:
            return false;
    }

    _activeEvent = event;
    _stepIndex = 0;
    _playing = true;
    _inOnPhase = true;
    _phaseStartMs = nowMs;
    setOutput(true);
    return true;
}

void BuzzerManager::update(uint32_t nowMs) {
    if (!_playing || !_pattern) {
        return;
    }

    const BuzzerPulse& p = _pattern[_stepIndex];
    uint32_t elapsed = (uint32_t)(nowMs - _phaseStartMs);

    if (_inOnPhase) {
        if (elapsed >= p.onMs) {
            setOutput(false);
            if (p.offMs > 0) {
                _inOnPhase = false;
                _phaseStartMs = nowMs;
            } else {
                ++_stepIndex;
                if (_stepIndex >= _stepCount) {
                    stop();
                } else {
                    _inOnPhase = true;
                    _phaseStartMs = nowMs;
                    setOutput(true);
                }
            }
        }
    } else {
        if (elapsed >= p.offMs) {
            ++_stepIndex;
            if (_stepIndex >= _stepCount) {
                stop();
            } else {
                _inOnPhase = true;
                _phaseStartMs = nowMs;
                setOutput(true);
            }
        }
    }
}

void BuzzerManager::stop() {
    _playing = false;
    _inOnPhase = false;
    _activeEvent = BUZZ_NONE;
    _stepIndex = 0;
    _stepCount = 0;
    _pattern = nullptr;
    setOutput(false);
}
