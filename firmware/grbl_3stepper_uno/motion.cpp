#include "motion.h"
#include <math.h>
#include <stdlib.h>

#ifdef ARDUINO
#include <Arduino.h>
#else
extern void pinMode(uint8_t pin, uint8_t mode);
extern void digitalWrite(uint8_t pin, uint8_t val);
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

// 28BYJ-48 ULN2003 8-step half-step sequence in logical coil order (IN1, IN2, IN3, IN4).
// Bit 0 = IN1, Bit 1 = IN2, Bit 2 = IN3, Bit 3 = IN4.
// Energizes neighboring coils for smooth half-stepping:
//   0: IN1
//   1: IN1 + IN2
//   2: IN2
//   3: IN2 + IN3
//   4: IN3
//   5: IN3 + IN4
//   6: IN4
//   7: IN4 + IN1
static const uint8_t HALF_STEP_SEQ[8] = {
    0b0001,
    0b0011,
    0b0010,
    0b0110,
    0b0100,
    0b1100,
    0b1000,
    0b1001
};

UnipolarStepper::UnipolarStepper(uint8_t in1, uint8_t in2, uint8_t in3, uint8_t in4, bool invert)
    : _phase(0), _coilMask(0), _energized(false), _invert(invert) {
    _pins[0] = in1;
    _pins[1] = in2;
    _pins[2] = in3;
    _pins[3] = in4;
}

void UnipolarStepper::begin() {
    for (uint8_t i = 0; i < 4; ++i) {
        pinMode(_pins[i], OUTPUT);
        digitalWrite(_pins[i], LOW);
    }
    _phase = 0;
    _coilMask = 0;
    _energized = false;
}

void UnipolarStepper::writePhase(uint8_t mask) {
    _coilMask = mask;
    _energized = (mask != 0);
#if MOTORS_POWERED_ENABLED
    for (uint8_t i = 0; i < 4; ++i) {
        digitalWrite(_pins[i], (mask & (1U << i)) ? HIGH : LOW);
    }
#else
    // Safety lock active: keep ULN2003 inputs LOW until external 5V PSU is verified.
    for (uint8_t i = 0; i < 4; ++i) {
        digitalWrite(_pins[i], LOW);
    }
#endif
}

void UnipolarStepper::stepDirection(int8_t dir) {
    int8_t effectiveDir = _invert ? (int8_t)(-dir) : dir;
    if (effectiveDir > 0) {
        _phase = (uint8_t)((_phase + 1) & 0x07);
    } else if (effectiveDir < 0) {
        _phase = (uint8_t)((_phase + 7) & 0x07);
    }
    writePhase(HALF_STEP_SEQ[_phase]);
}

void UnipolarStepper::release() {
    writePhase(0);
}

MotionController::MotionController()
    : _motorX(X_IN1_PIN, X_IN2_PIN, X_IN3_PIN, X_IN4_PIN, false),
      _motorY(Y_IN1_PIN, Y_IN2_PIN, Y_IN3_PIN, Y_IN4_PIN, true),
      _motorZ(Z_IN1_PIN, Z_IN2_PIN, Z_IN3_PIN, Z_IN4_PIN, false),
      _queueHead(0),
      _queueTail(0),
      _queueCount(0),
      _activeTotalSteps(0),
      _activeStepIdx(0),
      _blockActive(false),
      _paused(false),
      _stepIntervalUs(2000),
      _lastStepUs(0),
      _lastMotionMs(0),
      _completedBlocks(0) {
    for (uint8_t i = 0; i < 3; ++i) {
        _posSteps[i] = 0;
        _workOffsetMm[i] = 0.0f;
        _activeStart[i] = 0;
        _activeTarget[i] = 0;
        _activeDelta[i] = 0;
        _activeDir[i] = 0;
        _bresErr[i] = 0;
    }
    for (uint8_t i = 0; i < MOTION_QUEUE_SIZE; ++i) {
        _queue[i].valid = false;
    }
    resetSettings();
}

void MotionController::resetSettings() {
    _settings.stepsPerMm[0] = DEFAULT_X_STEPS_PER_MM;
    _settings.stepsPerMm[1] = DEFAULT_Y_STEPS_PER_MM;
    _settings.stepsPerMm[2] = DEFAULT_Z_STEPS_PER_MM;
    _settings.maxRateMmMin[0] = DEFAULT_X_MAX_RATE_MM_MIN;
    _settings.maxRateMmMin[1] = DEFAULT_Y_MAX_RATE_MM_MIN;
    _settings.maxRateMmMin[2] = DEFAULT_Z_MAX_RATE_MM_MIN;
    _settings.maxTravelX = DEFAULT_X_MAX_TRAVEL_MM;
    _settings.maxTravelY = DEFAULT_Y_MAX_TRAVEL_MM;
    _settings.minTravelZ = DEFAULT_Z_MIN_TRAVEL_MM;
    _settings.maxTravelZ = DEFAULT_Z_MAX_TRAVEL_MM;
    _settings.penUpZ = DEFAULT_PEN_UP_Z_MM;
    _settings.penDownZ = DEFAULT_PEN_DOWN_Z_MM;
}

void MotionController::begin() {
    _motorX.begin();
    _motorY.begin();
    _motorZ.begin();
}

void MotionController::clampTarget(float& xMm, float& yMm, float& zMm) const {
    if (xMm < 0.0f) xMm = 0.0f;
    if (xMm > _settings.maxTravelX) xMm = _settings.maxTravelX;
    if (yMm < 0.0f) yMm = 0.0f;
    if (yMm > _settings.maxTravelY) yMm = _settings.maxTravelY;
    if (zMm < _settings.minTravelZ) zMm = _settings.minTravelZ;
    if (zMm > _settings.maxTravelZ) zMm = _settings.maxTravelZ;
}

bool MotionController::enqueueMove(float xMm, float yMm, float zMm, float feedRateMmMin, bool isRapid) {
    if (_queueCount >= MOTION_QUEUE_SIZE) {
        return false;
    }

    clampTarget(xMm, yMm, zMm);

    MotionBlock& b = _queue[_queueTail];
    b.targetSteps[0] = (int32_t)lroundf(xMm * _settings.stepsPerMm[0]);
    b.targetSteps[1] = (int32_t)lroundf(yMm * _settings.stepsPerMm[1]);
    b.targetSteps[2] = (int32_t)lroundf(zMm * _settings.stepsPerMm[2]);
    b.feedRateMmMin = feedRateMmMin > 1.0f ? feedRateMmMin : DEFAULT_FEED_RATE_MM_MIN;
    b.isRapid = isRapid;
    b.valid = true;

    _queueTail = (uint8_t)((_queueTail + 1) % MOTION_QUEUE_SIZE);
    ++_queueCount;
    _plannedTargetSteps[0] = b.targetSteps[0];
    _plannedTargetSteps[1] = b.targetSteps[1];
    _plannedTargetSteps[2] = b.targetSteps[2];
    return true;
}

bool MotionController::loadNextBlock(uint32_t nowUs) {
    if (_queueCount == 0) {
        return false;
    }

    const MotionBlock& b = _queue[_queueHead];
    _queueHead = (uint8_t)((_queueHead + 1) % MOTION_QUEUE_SIZE);
    --_queueCount;

    int32_t maxDelta = 0;
    for (uint8_t i = 0; i < 3; ++i) {
        _activeStart[i] = _posSteps[i];
        _activeTarget[i] = b.targetSteps[i];
        int32_t d = _activeTarget[i] - _activeStart[i];
        _activeDir[i] = (d > 0) ? 1 : ((d < 0) ? -1 : 0);
        _activeDelta[i] = (d >= 0) ? d : -d;
        if (_activeDelta[i] > maxDelta) {
            maxDelta = _activeDelta[i];
        }
    }

    if (maxDelta == 0) {
        ++_completedBlocks;
        return false;
    }

    _activeTotalSteps = maxDelta;
    _activeStepIdx = 0;
    for (uint8_t i = 0; i < 3; ++i) {
        _bresErr[i] = _activeTotalSteps / 2;
    }

    // Compute step interval in microseconds from feed rate and dominant axis distance
    float maxDistMm = 0.0f;
    for (uint8_t i = 0; i < 3; ++i) {
        float dist = (float)_activeDelta[i] / _settings.stepsPerMm[i];
        if (dist > maxDistMm) {
            maxDistMm = dist;
        }
    }
    float rateMmMin = b.isRapid ? DEFAULT_RAPID_RATE_MM_MIN : b.feedRateMmMin;
    if (rateMmMin < 1.0f) rateMmMin = 1.0f;
    float durationSec = (maxDistMm / rateMmMin) * 60.0f;
    float intervalUs = (durationSec * 1000000.0f) / (float)_activeTotalSteps;
    // 28BYJ-48 5V stepper safe ceiling without ramp: ~400 half-steps/sec (2500 us/step).
    if (intervalUs < 2500.0f) intervalUs = 2500.0f;
    if (intervalUs > 100000.0f) intervalUs = 100000.0f;
    _stepIntervalUs = (uint32_t)intervalUs;
    _lastStepUs = nowUs;
    _blockActive = true;
    return true;
}

void MotionController::stepActiveBlock() {
    for (uint8_t i = 0; i < 3; ++i) {
        _bresErr[i] += _activeDelta[i];
        if (_bresErr[i] >= _activeTotalSteps) {
            _bresErr[i] -= _activeTotalSteps;
            _posSteps[i] += _activeDir[i];
            if (i == 0) _motorX.stepDirection(_activeDir[i]);
            else if (i == 1) _motorY.stepDirection(_activeDir[i]);
            else _motorZ.stepDirection(_activeDir[i]);
        }
    }
    ++_activeStepIdx;
    if (_activeStepIdx >= _activeTotalSteps) {
        _blockActive = false;
        ++_completedBlocks;
    }
}

void MotionController::update(uint32_t nowMs, uint32_t nowUs) {
    if (_paused) {
        return;
    }

    if (!_blockActive) {
        loadNextBlock(nowUs);
    }

    if (_blockActive) {
        if ((uint32_t)(nowUs - _lastStepUs) >= _stepIntervalUs) {
            _lastStepUs = nowUs;
            _lastMotionMs = nowMs;
            stepActiveBlock();
        }
    } else if (anyMotorEnergized() && (uint32_t)(nowMs - _lastMotionMs) >= STEPPER_IDLE_DISABLE_MS) {
        releaseAllMotors();
    }
}

bool MotionController::isBusy() const {
    return _blockActive || _queueCount > 0;
}

void MotionController::pause() {
    _paused = true;
}

void MotionController::resume() {
    _paused = false;
}

void MotionController::emergencyStop() {
    _blockActive = false;
    _paused = false;
    _queueHead = 0;
    _queueTail = 0;
    _queueCount = 0;
    _plannedTargetSteps[0] = _posSteps[0];
    _plannedTargetSteps[1] = _posSteps[1];
    _plannedTargetSteps[2] = _posSteps[2];
    releaseAllMotors();
}

void MotionController::releaseAllMotors() {
    _motorX.release();
    _motorY.release();
    _motorZ.release();
}

void MotionController::setPositionMm(float xMm, float yMm, float zMm) {
    _posSteps[0] = (int32_t)lroundf(xMm * _settings.stepsPerMm[0]);
    _posSteps[1] = (int32_t)lroundf(yMm * _settings.stepsPerMm[1]);
    _posSteps[2] = (int32_t)lroundf(zMm * _settings.stepsPerMm[2]);
    _plannedTargetSteps[0] = _posSteps[0];
    _plannedTargetSteps[1] = _posSteps[1];
    _plannedTargetSteps[2] = _posSteps[2];
}

void MotionController::setWorkOffsetMm(float xMm, float yMm, float zMm) {
    _workOffsetMm[0] = xMm;
    _workOffsetMm[1] = yMm;
    _workOffsetMm[2] = zMm;
}

void MotionController::getWorkOffsetMm(float& xMm, float& yMm, float& zMm) const {
    xMm = _workOffsetMm[0];
    yMm = _workOffsetMm[1];
    zMm = _workOffsetMm[2];
}

void MotionController::getPositionMm(float& xMm, float& yMm, float& zMm) const {
    xMm = (float)_posSteps[0] / _settings.stepsPerMm[0];
    yMm = (float)_posSteps[1] / _settings.stepsPerMm[1];
    zMm = (float)_posSteps[2] / _settings.stepsPerMm[2];
}

void MotionController::getPlannedPositionMm(float& xMm, float& yMm, float& zMm) const {
    xMm = (float)_plannedTargetSteps[0] / _settings.stepsPerMm[0];
    yMm = (float)_plannedTargetSteps[1] / _settings.stepsPerMm[1];
    zMm = (float)_plannedTargetSteps[2] / _settings.stepsPerMm[2];
}

void MotionController::getPositionSteps(int32_t& x, int32_t& y, int32_t& z) const {
    x = _posSteps[0];
    y = _posSteps[1];
    z = _posSteps[2];
}

bool MotionController::anyMotorEnergized() const {
    return _motorX.isEnergized() || _motorY.isEnergized() || _motorZ.isEnergized();
}
