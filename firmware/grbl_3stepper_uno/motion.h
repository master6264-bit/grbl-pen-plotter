#ifndef GRBL_3STEPPER_MOTION_H
#define GRBL_3STEPPER_MOTION_H

#include <stdint.h>
#include "config.h"

struct MotionSettings {
    float stepsPerMm[3];
    float maxRateMmMin[3];
    float maxTravelX;
    float maxTravelY;
    float minTravelZ;
    float maxTravelZ;
    float penUpZ;
    float penDownZ;
};

struct MotionBlock {
    int32_t targetSteps[3];
    float feedRateMmMin;
    bool isRapid;
    bool valid;
};

enum ControllerState : uint8_t {
    STATE_INITIALIZING = 0,
    STATE_IDLE = 1,
    STATE_RUN = 2,
    STATE_HOLD = 3,
    STATE_ALARM = 4
};

class UnipolarStepper {
public:
    UnipolarStepper(uint8_t in1, uint8_t in2, uint8_t in3, uint8_t in4, bool invert = false);

    void begin();
    void stepDirection(int8_t dir);
    void release();
    uint8_t phaseIndex() const { return _phase; }
    bool isEnergized() const { return _energized; }
    uint8_t pin(uint8_t i) const { return _pins[i]; }
    uint8_t coilState() const { return _coilMask; }

private:
    void writePhase(uint8_t mask);

    uint8_t _pins[4];
    uint8_t _phase;
    uint8_t _coilMask;
    bool _energized;
    bool _invert;
};

class MotionController {
public:
    MotionController();

    void begin();
    void resetSettings();
    void update(uint32_t nowMs, uint32_t nowUs);

    bool enqueueMove(float xMm, float yMm, float zMm, float feedRateMmMin, bool isRapid);
    bool isBusy() const;
    bool hasQueuedBlocks() const { return _queueCount > 0; }
    uint8_t queueCount() const { return _queueCount; }
    uint8_t queueFree() const { return MOTION_QUEUE_SIZE - _queueCount; }

    void pause();
    void resume();
    void emergencyStop();
    void releaseAllMotors();
    void setPositionMm(float xMm, float yMm, float zMm);
    void setWorkOffsetMm(float xMm, float yMm, float zMm);
    void getWorkOffsetMm(float& xMm, float& yMm, float& zMm) const;

    void getPositionMm(float& xMm, float& yMm, float& zMm) const;
    void getPlannedPositionMm(float& xMm, float& yMm, float& zMm) const;
    void getPositionSteps(int32_t& x, int32_t& y, int32_t& z) const;
    uint32_t completedBlocks() const { return _completedBlocks; }
    void resetCompletedBlocks() { _completedBlocks = 0; }
    bool isPaused() const { return _paused; }
    bool anyMotorEnergized() const;

    MotionSettings& settings() { return _settings; }
    const MotionSettings& settings() const { return _settings; }

    const UnipolarStepper& motorX() const { return _motorX; }
    const UnipolarStepper& motorY() const { return _motorY; }
    const UnipolarStepper& motorZ() const { return _motorZ; }

private:
    bool loadNextBlock(uint32_t nowUs);
    void stepActiveBlock();
    void clampTarget(float& xMm, float& yMm, float& zMm) const;

    UnipolarStepper _motorX;
    UnipolarStepper _motorY;
    UnipolarStepper _motorZ;

    MotionSettings _settings;
    MotionBlock _queue[MOTION_QUEUE_SIZE];
    uint8_t _queueHead;
    uint8_t _queueTail;
    uint8_t _queueCount;

    int32_t _posSteps[3];
    int32_t _plannedTargetSteps[3];
    float _workOffsetMm[3];
    int32_t _activeStart[3];
    int32_t _activeTarget[3];
    int32_t _activeDelta[3];
    int8_t _activeDir[3];
    int32_t _activeTotalSteps;
    int32_t _activeStepIdx;
    int32_t _bresErr[3];

    bool _blockActive;
    bool _paused;
    uint32_t _stepIntervalUs;
    uint32_t _lastStepUs;
    uint32_t _lastMotionMs;
    uint32_t _completedBlocks;
};

#endif // GRBL_3STEPPER_MOTION_H
