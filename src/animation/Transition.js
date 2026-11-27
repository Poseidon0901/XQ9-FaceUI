/**
 * Standard easing functions and channel-keyed property transition runner.
 */

export const EASINGS = Object.freeze({
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => 1 - (1 - t) * (1 - t),
  easeInOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutQuart: (t) => 1 - Math.pow(1 - t, 4),
  easeInOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  easeOutBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  saccade: (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // Rapid ballistic onset (covers ~60% in first 25%) with natural organic micro-settle
    const p = 1 - Math.pow(1 - t, 3.2);
    const settle = Math.sin(t * Math.PI) * Math.pow(1 - t, 2.2) * 0.035;
    return p + settle;
  },
});

/**
 * Resolve an easing function from name or callable, falling back to easeOutCubic.
 * @param {string | ((t: number) => number)} [easing]
 * @returns {(t: number) => number}
 */
export function resolveEasing(easing) {
  if (typeof easing === 'function') return easing;
  if (typeof easing === 'string' && EASINGS[easing]) return EASINGS[easing];
  return EASINGS.easeOutCubic;
}

let nextTransitionId = 1;

/**
 * Smoothly interpolates numeric properties on a target object over duration (ms).
 */
export class Transition {
  /**
   * @param {object} config
   * @param {string} config.channel Unique property channel name to prevent conflicts
   * @param {object} config.targetObject Mutable object inside StateManager.current
   * @param {Record<string, number>} config.toValues Target numeric property values
   * @param {number} [config.duration=280] Duration in ms
   * @param {string | ((t: number) => number)} [config.easing='easeOutCubic']
   * @param {(result: { completed: boolean, interrupted: boolean }) => void} [config.onFinish]
   */
  constructor({ channel, targetObject, toValues, duration = 280, easing = 'easeOutCubic', onFinish }) {
    this.id = nextTransitionId++;
    this.channel = channel;
    this.targetObject = targetObject;
    this.keys = Object.keys(toValues);
    this.fromValues = {};
    this.toValues = {};

    for (const key of this.keys) {
      const startVal = Number.isFinite(targetObject[key]) ? targetObject[key] : toValues[key];
      this.fromValues[key] = startVal;
      this.toValues[key] = toValues[key];
    }

    this.duration = Math.max(0, Number.isFinite(duration) ? duration : 280);
    this.easingFn = resolveEasing(easing);
    this.elapsed = 0;
    this.finished = false;
    this._onFinish = onFinish;
  }

  /**
   * Advance the transition by dt milliseconds.
   * @param {number} dt
   * @returns {boolean} True when transition reached completion.
   */
  step(dt) {
    if (this.finished) return true;

    if (this.duration <= 0) {
      this._applyProgress(1);
      this.finish(false);
      return true;
    }

    this.elapsed += dt;
    const rawT = Math.min(1, this.elapsed / this.duration);
    const easedT = this.easingFn(rawT);
    this._applyProgress(easedT);

    if (rawT >= 1) {
      this.finish(false);
      return true;
    }
    return false;
  }

  _applyProgress(easedT) {
    for (const key of this.keys) {
      const a = this.fromValues[key];
      const b = this.toValues[key];
      this.targetObject[key] = a + (b - a) * easedT;
    }
  }

  /**
   * Mark transition finished (either completed normally or interrupted).
   * @param {boolean} interrupted
   */
  finish(interrupted) {
    if (this.finished) return;
    this.finished = true;
    if (typeof this._onFinish === 'function') {
      this._onFinish({ completed: !interrupted, interrupted });
    }
  }
}
