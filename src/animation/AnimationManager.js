import { Transition } from './Transition.js';
import { BlinkAnimation } from './BlinkAnimation.js';
import { IdleAnimation } from './IdleAnimation.js';

/**
 * Centralized requestAnimationFrame scheduler coordinating channel transitions,
 * natural/manual blinking, procedural idle movement, and speech mouth modulation.
 *
 * Automatically pauses the rAF loop whenever no animations are active to avoid
 * unnecessary CPU usage while static, sleeping, or in background tabs.
 */
export class AnimationManager {
  /**
   * @param {object} config
   * @param {import('../core/StateManager.js').StateManager} config.stateManager
   * @param {import('../core/EventEmitter.js').EventEmitter} config.events
   * @param {() => void} config.onRenderFrame
   */
  constructor({ stateManager, events, onRenderFrame }) {
    this.stateManager = stateManager;
    this.events = events;
    this.onRenderFrame = onRenderFrame;

    /** @type {Map<string, Transition>} */
    this.transitions = new Map();

    this.idleAnimation = new IdleAnimation(stateManager.modifiers.idle);
    this.idleAnimation.setEnabled(stateManager.meta.idleEnabled);

    this.blinkAnimation = new BlinkAnimation({
      blinkModifier: stateManager.modifiers.blink,
      onBlinkStart: (info) => {
        this.events.emit('blink', info);
        this.events.emit('animationStart', { type: 'blink', ...info });
      },
      onBlinkComplete: (info) => {
        this.events.emit('animationComplete', { type: 'blink', ...info });
      },
      onScheduleWake: () => this.requestFrame(),
    });
    this.blinkAnimation.setAutoEnabled(stateManager.meta.idleEnabled);

    this._talk = {
      active: false,
      targetLevel: 0,
      currentLevel: 0,
      phase: 0,
    };

    this._rafId = null;
    this._lastTimestamp = 0;
    this._destroyed = false;
    this._hidden = typeof document !== 'undefined' ? document.hidden : false;

    this._boundTick = this._tick.bind(this);
    this._boundVisibilityChange = this._handleVisibilityChange.bind(this);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._boundVisibilityChange);
    }

    if (this._hasActiveWork()) {
      this.requestFrame();
    }
  }

  /**
   * Start or replace a transition on a named property channel.
   * Guarantees non-conflicting animation updates per channel.
   * @param {object} params
   * @returns {Promise<{ completed: boolean, interrupted: boolean }>}
   */
  runTransition({ channel, targetObject, toValues, duration = 280, easing = 'easeOutCubic' }) {
    if (this._destroyed) {
      return Promise.resolve({ completed: false, interrupted: true });
    }

    const existing = this.transitions.get(channel);
    if (existing) {
      this.transitions.delete(channel);
      existing.finish(true);
    }

    return new Promise((resolve) => {
      const transition = new Transition({
        channel,
        targetObject,
        toValues,
        duration,
        easing,
        onFinish: (result) => {
          this.events.emit('animationComplete', {
            type: 'transition',
            channel,
            ...result,
          });
          resolve(result);
        },
      });

      this.events.emit('animationStart', {
        type: 'transition',
        channel,
        duration: transition.duration,
      });

      if (transition.duration <= 0) {
        transition.step(0);
        this.onRenderFrame();
        return;
      }

      this.transitions.set(channel, transition);
      this.requestFrame();
    });
  }

  /**
   * Cancel a specific transition channel if active.
   * @param {string} channel
   */
  cancelChannel(channel) {
    const existing = this.transitions.get(channel);
    if (existing) {
      this.transitions.delete(channel);
      existing.finish(true);
    }
  }

  /**
   * Trigger a blink animation.
   * @param {object} [options]
   */
  blink(options) {
    if (this._destroyed) return Promise.resolve({ completed: false, interrupted: true });
    return this.blinkAnimation.trigger(options);
  }

  /**
   * Check whether a blink animation is currently running.
   * @returns {boolean}
   */
  isBlinking() {
    return this.blinkAnimation.isAnimating();
  }

  /**
   * Toggle idle behavior (micro-motion + natural randomized blinking).
   * @param {boolean} enabled
   */
  setIdle(enabled) {
    const active = Boolean(enabled);
    this.idleAnimation.setEnabled(active);
    this.blinkAnimation.setAutoEnabled(active && !this.stateManager.meta.isSleeping);
    this.requestFrame();
  }

  /**
   * Start or update speech modulation at normalized energy level [0..1].
   * @param {number} level
   */
  startTalk(level) {
    if (this._destroyed) return;
    const wasActive = this._talk.active;
    this._talk.active = level > 0;
    this._talk.targetLevel = level;

    if (!wasActive && this._talk.active) {
      this._talk.phase = 0;
      this.events.emit('animationStart', { type: 'talk', level });
    }
    this.requestFrame();
  }

  /**
   * Gracefully stop speech modulation and ease mouth back to baseline.
   */
  stopTalk() {
    if (!this._talk.active && this._talk.targetLevel === 0) return;
    this._talk.active = false;
    this._talk.targetLevel = 0;
    this.requestFrame();
  }

  /**
   * Notify scheduler of sleep state so autonomous blink/idle pause cleanly.
   * @param {boolean} sleeping
   */
  setSleeping(sleeping) {
    if (sleeping) {
      this.idleAnimation.setEnabled(false);
      this.blinkAnimation.setPaused(true);
      this.stopTalk();
    } else {
      const idleEnabled = this.stateManager.meta.idleEnabled;
      this.idleAnimation.setEnabled(idleEnabled);
      this.blinkAnimation.setPaused(false);
      this.blinkAnimation.setAutoEnabled(idleEnabled);
    }
    this.requestFrame();
  }

  /**
   * Stop all active transitions, blinks, speech, and idle motion immediately.
   */
  stopAll() {
    for (const [channel, transition] of this.transitions.entries()) {
      this.transitions.delete(channel);
      transition.finish(true);
    }

    this.blinkAnimation.cancel();
    this.blinkAnimation.setAutoEnabled(false);

    this.idleAnimation.setEnabled(false);
    this.idleAnimation.resetImmediate();

    const wasTalking = this._talk.active || this._talk.currentLevel > 0.001;
    this._talk.active = false;
    this._talk.targetLevel = 0;
    this._talk.currentLevel = 0;
    this.stateManager.modifiers.talk.openBoost = 0;
    this.stateManager.modifiers.talk.widthScale = 1;
    this.stateManager.modifiers.talk.curvatureBoost = 0;
    this.stateManager.modifiers.talk.whiskerSpreadBoost = 0;

    if (wasTalking) {
      this.events.emit('animationComplete', {
        type: 'talk',
        completed: false,
        interrupted: true,
      });
    }

    this._stopLoop();
    this.onRenderFrame();
  }

  /**
   * Wake the centralized rAF scheduler if work exists and tab is visible.
   */
  requestFrame() {
    if (this._destroyed || this._hidden) return;
    if (this._rafId !== null) return;
    this._lastTimestamp = 0;
    this._rafId = requestAnimationFrame(this._boundTick);
  }

  _hasActiveWork() {
    return (
      this.transitions.size > 0 ||
      this.blinkAnimation.isAnimating() ||
      this.idleAnimation.isActive() ||
      this._talk.active ||
      this._talk.currentLevel > 0.002
    );
  }

  _stepTalk(dt) {
    const tState = this._talk;
    const mod = this.stateManager.modifiers.talk;
    const wasTalking = tState.currentLevel > 0.002 || tState.active;

    if (!wasTalking) return;

    const dtSec = dt * 0.001;
    const lerpRate = Math.min(1, dtSec * (tState.active ? 14 : 18));
    tState.currentLevel += (tState.targetLevel - tState.currentLevel) * lerpRate;

    if (!tState.active && tState.currentLevel <= 0.002) {
      tState.currentLevel = 0;
      mod.openBoost = 0;
      mod.widthScale = 1;
      mod.curvatureBoost = 0;
      mod.whiskerSpreadBoost = 0;
      this.events.emit('animationComplete', {
        type: 'talk',
        completed: true,
        interrupted: false,
      });
      return;
    }

    tState.phase += dtSec;
    const p = tState.phase;

    // Expressive feline meow / chirp cadence:
    // Discrete rounded syllable pulses that cleanly settle back to the closed `w` between phrases
    const phraseGate = Math.max(
      0.25,
      Math.min(1, 0.68 + 0.32 * Math.sin(p * 2.2 + 0.35) + 0.14 * Math.sin(p * 4.7))
    );
    const chirp = Math.max(
      0,
      0.56 + 0.44 * Math.sin(p * 9.6 - 0.28) + 0.16 * Math.sin(p * 17.8 + 0.65)
    );
    const normalized = Math.pow(Math.min(1, chirp * phraseGate), 0.85);
    const amp = tState.currentLevel;

    mod.openBoost = amp * normalized * 0.72;
    mod.widthScale = 1 - amp * normalized * 0.18;
    mod.curvatureBoost = amp * normalized * 0.12;
    mod.whiskerSpreadBoost = amp * normalized * 0.14;
  }

  _tick(timestamp) {
    this._rafId = null;
    if (this._destroyed || this._hidden) return;

    const rawDt = this._lastTimestamp ? timestamp - this._lastTimestamp : 16.67;
    this._lastTimestamp = timestamp;
    // Clamp dt to avoid giant jumps after debugger pauses or frame stalls
    const dt = Math.min(50, Math.max(0, rawDt));

    // 1. Step active property transitions
    if (this.transitions.size > 0) {
      for (const [channel, transition] of Array.from(this.transitions.entries())) {
        const done = transition.step(dt);
        if (done) {
          this.transitions.delete(channel);
        }
      }
    }

    // 2. Step blink curve
    if (this.blinkAnimation.isAnimating()) {
      this.blinkAnimation.step(dt);
    }

    // 3. Step subtle idle motion
    if (this.idleAnimation.isActive()) {
      this.idleAnimation.step(dt);
    }

    // 4. Step speech modulation
    this._stepTalk(dt);

    // 5. Render composed frame
    this.onRenderFrame();

    // 6. Schedule next frame ONLY if animations remain active
    if (this._hasActiveWork()) {
      this._rafId = requestAnimationFrame(this._boundTick);
    } else {
      this._lastTimestamp = 0;
    }
  }

  _stopLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._lastTimestamp = 0;
  }

  _handleVisibilityChange() {
    this._hidden = document.hidden;
    if (this._hidden) {
      this._stopLoop();
      this.blinkAnimation.setPaused(true);
    } else if (!this._destroyed) {
      this.blinkAnimation.setPaused(this.stateManager.meta.isSleeping);
      if (this._hasActiveWork()) {
        this.requestFrame();
      }
    }
  }

  destroy() {
    this._destroyed = true;
    this._stopLoop();
    for (const [channel, transition] of this.transitions.entries()) {
      this.transitions.delete(channel);
      transition.finish(true);
    }
    this.blinkAnimation.destroy();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._boundVisibilityChange);
    }
  }
}
