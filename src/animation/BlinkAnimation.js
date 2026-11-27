import { EASINGS } from './Transition.js';

/**
 * Controls both deterministic blinks and natural randomized autonomous blinking.
 * Modulates StateManager.modifiers.blink without mutating base eye expressions.
 */
export class BlinkAnimation {
  /**
   * @param {object} config
   * @param {{ left: number, right: number }} config.blinkModifier
   * @param {(info: { eye: string, duration: number, autonomous: boolean }) => void} [config.onBlinkStart]
   * @param {(info: { eye: string, completed: boolean, interrupted: boolean }) => void} [config.onBlinkComplete]
   * @param {() => void} [config.onScheduleWake]
   */
  constructor({ blinkModifier, onBlinkStart, onBlinkComplete, onScheduleWake }) {
    this.blinkModifier = blinkModifier;
    this.onBlinkStart = onBlinkStart;
    this.onBlinkComplete = onBlinkComplete;
    this.onScheduleWake = onScheduleWake;

    this.config = {
      minInterval: 2400,
      maxInterval: 6200,
      duration: 190,
      doubleBlinkChance: 0.16,
    };

    this.autoEnabled = true;
    this.paused = false;

    this._active = false;
    this._elapsed = 0;
    this._duration = this.config.duration;
    this._eye = 'both';
    this._closeTarget = 0;
    this._resolver = null;
    this._timerId = null;
  }

  /**
   * Update randomized blink parameters.
   * @param {object} [options]
   */
  configure(options = {}) {
    if (Number.isFinite(options.minInterval) && options.minInterval >= 300) {
      this.config.minInterval = options.minInterval;
    }
    if (Number.isFinite(options.maxInterval) && options.maxInterval >= this.config.minInterval) {
      this.config.maxInterval = options.maxInterval;
    }
    if (Number.isFinite(options.duration) && options.duration >= 60) {
      this.config.duration = options.duration;
    }
    if (Number.isFinite(options.doubleBlinkChance)) {
      this.config.doubleBlinkChance = Math.min(1, Math.max(0, options.doubleBlinkChance));
    }
    if (this.autoEnabled && !this.paused) {
      this._scheduleNextAutoBlink();
    }
  }

  /**
   * Enable or disable autonomous randomized blinking.
   * @param {boolean} enabled
   */
  setAutoEnabled(enabled) {
    this.autoEnabled = Boolean(enabled);
    if (this.autoEnabled && !this.paused) {
      this._scheduleNextAutoBlink();
    } else {
      this._clearTimer();
    }
  }

  /**
   * Pause or resume autonomous blink timer (used during sleep or hidden tab).
   * @param {boolean} paused
   */
  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      this._clearTimer();
    } else if (this.autoEnabled) {
      this._scheduleNextAutoBlink();
    }
  }

  /**
   * Trigger a blink immediately.
   * @param {object} [options]
   * @param {'both' | 'left' | 'right'} [options.eye='both']
   * @param {number} [options.duration]
   * @param {number} [options.intensity=1]
   * @param {boolean} [options._autonomous=false]
   * @returns {Promise<{ completed: boolean, interrupted: boolean }>}
   */
  trigger(options = {}) {
    // Interrupt previous unfinished blink cleanly
    if (this._active) {
      this._finish(true);
    }

    const eye = options.eye === 'left' || options.eye === 'right' ? options.eye : 'both';
    const duration = Number.isFinite(options.duration) && options.duration > 0
      ? Math.max(60, Math.min(1500, options.duration))
      : this.config.duration;
    const intensity = Number.isFinite(options.intensity)
      ? Math.min(1, Math.max(0.1, options.intensity))
      : 1;

    this._active = true;
    this._elapsed = 0;
    this._duration = duration;
    this._eye = eye;
    this._closeTarget = 1 - intensity;

    if (typeof this.onBlinkStart === 'function') {
      this.onBlinkStart({
        eye,
        duration,
        autonomous: Boolean(options._autonomous),
      });
    }
    if (typeof this.onScheduleWake === 'function') {
      this.onScheduleWake();
    }

    // Reset auto-blink timer after manual blink so an auto-blink doesn't fire 50ms later
    if (this.autoEnabled && !this.paused && !options._autonomous) {
      this._scheduleNextAutoBlink();
    }

    return new Promise((resolve) => {
      this._resolver = resolve;
    });
  }

  /**
   * Advance active blink curve by dt milliseconds.
   * @param {number} dt
   */
  step(dt) {
    if (!this._active) return;

    this._elapsed += dt;
    const t = Math.min(1, this._elapsed / this._duration);

    let factor;
    if (t < 0.36) {
      // Snappy close
      const k = EASINGS.easeInQuad(t / 0.36);
      factor = 1 - (1 - this._closeTarget) * k;
    } else if (t < 0.46) {
      // Brief closed apex
      factor = this._closeTarget;
    } else {
      // Smooth natural open
      const k = EASINGS.easeOutCubic((t - 0.46) / 0.54);
      factor = this._closeTarget + (1 - this._closeTarget) * k;
    }

    if (this._eye === 'both' || this._eye === 'left') {
      this.blinkModifier.left = factor;
    }
    if (this._eye === 'both' || this._eye === 'right') {
      this.blinkModifier.right = factor;
    }

    if (t >= 1) {
      this._finish(false);
    }
  }

  /**
   * Cancel active blink and reset blink multipliers back to 1.
   */
  cancel() {
    if (this._active) {
      this._finish(true);
    }
    this.blinkModifier.left = 1;
    this.blinkModifier.right = 1;
  }

  isAnimating() {
    return this._active;
  }

  _finish(interrupted) {
    const eye = this._eye;
    const resolve = this._resolver;
    this._active = false;
    this._resolver = null;

    if (!interrupted) {
      if (eye === 'both' || eye === 'left') this.blinkModifier.left = 1;
      if (eye === 'both' || eye === 'right') this.blinkModifier.right = 1;
    }

    if (typeof this.onBlinkComplete === 'function') {
      this.onBlinkComplete({ eye, completed: !interrupted, interrupted });
    }
    if (resolve) {
      resolve({ completed: !interrupted, interrupted });
    }
  }

  _scheduleNextAutoBlink(overrideDelay) {
    this._clearTimer();
    if (!this.autoEnabled || this.paused) return;

    const { minInterval, maxInterval } = this.config;
    const delay =
      overrideDelay ??
      minInterval + Math.random() * Math.max(100, maxInterval - minInterval);

    this._timerId = setTimeout(() => {
      this._timerId = null;
      if (!this.autoEnabled || this.paused) return;

      const isDouble = overrideDelay === undefined && Math.random() < this.config.doubleBlinkChance;
      this.trigger({ eye: 'both', _autonomous: true }).then((res) => {
        if (!res.completed || !this.autoEnabled || this.paused) return;
        if (isDouble) {
          this._scheduleNextAutoBlink(130 + Math.random() * 90);
        } else {
          this._scheduleNextAutoBlink();
        }
      });
    }, delay);
  }

  _clearTimer() {
    if (this._timerId !== null) {
      clearTimeout(this._timerId);
      this._timerId = null;
    }
  }

  destroy() {
    this._clearTimer();
    this.cancel();
  }
}
