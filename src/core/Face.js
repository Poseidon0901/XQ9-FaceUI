import { FaceController } from './FaceController.js';

/**
 * Resolve a mount target from an HTMLElement or CSS selector.
 * @param {HTMLElement | string} target
 * @returns {HTMLElement}
 */
function resolveContainer(target) {
  if (typeof target === 'string') {
    const el = document.querySelector(target);
    if (!el || !(el instanceof HTMLElement)) {
      throw new Error(`[NeonFace] No HTMLElement matched selector "${target}".`);
    }
    return el;
  }
  if (target instanceof HTMLElement) {
    return target;
  }
  throw new TypeError('[NeonFace] Container must be an HTMLElement or valid CSS selector.');
}

/**
 * Public API facade for the Neon Face Engine.
 * Exposes a clean, renderer-agnostic control surface suitable for UI bindings,
 * external scripts, or remote WebSocket command bridges.
 */
export class Face {
  /**
   * @param {HTMLElement | string} container Mount container element or CSS selector
   * @param {object} [options] Initial configuration
   * @param {string} [options.color='#ffffff'] Initial neon color
   * @param {number} [options.glowIntensity=0.8] Initial glow intensity [0..2]
   * @param {number} [options.glowRadius=18] Initial glow blur radius in px [0..80]
   * @param {number} [options.scale=1.0] Initial face scale [0.25..2.5]
   * @param {string} [options.expression='neutral'] Initial expression preset
   * @param {boolean} [options.idle=true] Enable autonomous idle movement & blinking
   * @param {object} [options.blink] Blink configuration ({ minInterval, maxInterval, duration, doubleBlinkChance })
   */
  constructor(container, options = {}) {
    const el = resolveContainer(container);
    this._controller = new FaceController(el, options);
  }

  // ---------------------------------------------------------------------------
  // Eyes
  // ---------------------------------------------------------------------------

  /**
   * Trigger a blink animation.
   * @param {object} [options]
   * @param {'both' | 'left' | 'right'} [options.eye='both']
   * @param {number} [options.duration] Duration in milliseconds
   * @param {number} [options.intensity=1] Closure amount [0.1..1]
   * @returns {Promise<{ completed: boolean, interrupted: boolean }>}
   */
  blink(options) {
    return this._controller.blink(options);
  }

  /**
   * Explicitly blink both eyes symmetrically.
   * @param {object} [options]
   * @returns {Promise<{ completed: boolean, interrupted: boolean }>}
   */
  blinkBoth(options) {
    return this._controller.blinkBoth(options);
  }

  /**
   * Configure natural randomized blink timing and speed.
   * @param {object} options
   * @param {number} [options.minInterval] Minimum interval in ms (>= 300)
   * @param {number} [options.maxInterval] Maximum interval in ms
   * @param {number} [options.duration] Default blink duration in ms
   * @param {number} [options.doubleBlinkChance] Probability [0..1]
   * @returns {this}
   */
  configureBlink(options) {
    this._controller.configureBlink(options);
    return this;
  }

  /**
   * Set eye shape/openness via preset name, numeric openness, or per-eye map.
   * @param {string | number | object} state
   * @param {object} [options]
   * @returns {this}
   */
  setEyes(state, options) {
    this._controller.setEyes(state, options);
    return this;
  }

  /**
   * Smoothly shift gaze direction in normalized coordinates [-1..1].
   * @param {number} x Horizontal gaze (-1 left, +1 right)
   * @param {number} y Vertical gaze (-1 up, +1 down)
   * @param {object} [options]
   * @returns {this}
   */
  lookAt(x, y, options) {
    this._controller.lookAt(x, y, options);
    return this;
  }

  /**
   * Set proportional eye size multiplier [0.4..2.0].
   * @param {number} size
   * @param {object} [options]
   * @returns {this}
   */
  setEyeSize(size, options) {
    this._controller.setEyeSize(size, options);
    return this;
  }

  /**
   * Set horizontal spacing multiplier between eyes [0.5..1.8].
   * @param {number} spacing
   * @param {object} [options]
   * @returns {this}
   */
  setEyeSpacing(spacing, options) {
    this._controller.setEyeSpacing(spacing, options);
    return this;
  }

  // ---------------------------------------------------------------------------
  // Mouth
  // ---------------------------------------------------------------------------

  /**
   * Set mouth shape preset ('w'/'cat', 'neutral', 'smile'/'happy', 'frown'/'sad',
   * 'angry', 'open'/'surprised'/'o', 'curious'/'smirk', 'flat'/'line', 'sleepy')
   * or a custom parametric descriptor.
   * @param {string | object} shape
   * @param {object} [options]
   * @returns {this}
   */
  setMouth(shape, options) {
    this._controller.setMouth(shape, options);
    return this;
  }

  /**
   * Set baseline mouth openness [0..1].
   * @param {number} value
   * @param {object} [options]
   * @returns {this}
   */
  setMouthOpen(value, options) {
    this._controller.setMouthOpen(value, options);
    return this;
  }

  /**
   * Start or update live speech mouth modulation at energy level [0..1].
   * @param {number} [level=0.6]
   * @returns {this}
   */
  talk(level = 0.6) {
    this._controller.talk(level);
    return this;
  }

  /**
   * Stop speech modulation and ease mouth closed smoothly.
   * @returns {this}
   */
  stopTalking() {
    this._controller.stopTalking();
    return this;
  }

  /**
   * Display a centered bottom neon HUD caption for `duration` ms,
   * optionally playing the talking animation for the duration.
   * Skips if `msg` is empty or omitted.
   * @param {string} msg Text message to display
   * @param {number} [duration=1000] Display duration in milliseconds [50..60000]
   * @param {string} [color] CSS text color (defaults to current face color)
   * @param {boolean} [speak=true] Play talking animation while text is shown
   * @returns {Promise<{ shown: boolean, text?: string, interrupted?: boolean }>}
   */
  showText(msg, duration = 1000, color, speak = true) {
    return this._controller.showText(msg, duration, color, speak);
  }

  // ---------------------------------------------------------------------------
  // Whiskers
  // ---------------------------------------------------------------------------

  /**
   * Set whiskers parameters (length multiplier, descriptor object, or per-cheek map).
   * @param {number | object} shape
   * @param {object} [options]
   * @returns {this}
   */
  setWhiskers(shape, options) {
    this._controller.setWhiskers(shape, options);
    return this;
  }

  // ---------------------------------------------------------------------------
  // Expressions
  // ---------------------------------------------------------------------------

  /**
   * Transition to a named expression preset ('neutral', 'happy', 'sad', 'angry',
   * 'surprised', 'curious', 'sleepy'). Composable with eye and mouth overrides.
   * @param {string} name
   * @param {object} [options]
   * @param {number} [options.duration=320]
   * @param {string | Function} [options.easing]
   * @param {boolean} [options.preserveEyes=false]
   * @param {boolean} [options.preserveMouth=false]
   * @returns {Promise<{ expression?: string, completed: boolean, interrupted: boolean }>}
   */
  expression(name, options) {
    return this._controller.expression(name, options);
  }

  // ---------------------------------------------------------------------------
  // Animation
  // ---------------------------------------------------------------------------

  /**
   * Enable or disable autonomous idle movement and natural blinking.
   * @param {boolean} [enabled=true]
   * @returns {this}
   */
  idle(enabled = true) {
    this._controller.idle(enabled);
    return this;
  }

  /**
   * Transition smoothly into sleeping mode and pause autonomous blink/idle motion.
   * @param {object} [options]
   * @returns {Promise<{ completed: boolean, interrupted: boolean }>}
   */
  sleep(options) {
    return this._controller.sleep(options);
  }

  /**
   * Wake from sleeping mode and restore previous expression and idle behavior.
   * @param {object} [options]
   * @returns {Promise<{ expression?: string, completed: boolean, interrupted: boolean }>}
   */
  wake(options) {
    return this._controller.wake(options);
  }

  /**
   * Stop all running animations and freeze the face cleanly at its current pose.
   * @returns {this}
   */
  stopAnimation() {
    this._controller.stopAnimation();
    return this;
  }

  /**
   * Reset all facial, gaze, and appearance properties back to defaults.
   * @param {object} [options]
   * @param {boolean} [options.immediate=false]
   * @param {boolean} [options.idle=true]
   * @returns {this}
   */
  reset(options) {
    this._controller.reset(options);
    return this;
  }

  // ---------------------------------------------------------------------------
  // Appearance
  // ---------------------------------------------------------------------------

  /**
   * Set line-art and neon glow color using any valid CSS color string.
   * @param {string} color
   * @returns {this}
   */
  setColor(color) {
    this._controller.setColor(color);
    return this;
  }

  /**
   * Set soft neon glow intensity [0..2].
   * @param {number} intensity
   * @param {object} [options]
   * @returns {this}
   */
  setGlow(intensity, options) {
    this._controller.setGlow(intensity, options);
    return this;
  }

  /**
   * Set layered glow blur radius in px [0..80].
   * @param {number} radius
   * @param {object} [options]
   * @returns {this}
   */
  setGlowRadius(radius, options) {
    this._controller.setGlowRadius(radius, options);
    return this;
  }

  /**
   * Set face scale factor [0.25..2.5].
   * @param {number} scale
   * @param {object} [options]
   * @returns {this}
   */
  setScale(scale, options) {
    this._controller.setScale(scale, options);
    return this;
  }

  // ---------------------------------------------------------------------------
  // Events & Inspection
  // ---------------------------------------------------------------------------

  /**
   * Subscribe to an engine event ('blink', 'expressionChange', 'animationStart',
   * 'animationComplete', 'stateChange', 'talkStart', 'talkStop', 'textStart',
   * 'textEnd', 'sleep', 'wake', 'warning').
   * @param {string} event
   * @param {Function} callback
   * @returns {this}
   */
  on(event, callback) {
    this._controller.events.on(event, callback);
    return this;
  }

  /**
   * Subscribe once to an engine event.
   * @param {string} event
   * @param {Function} callback
   * @returns {this}
   */
  once(event, callback) {
    this._controller.events.once(event, callback);
    return this;
  }

  /**
   * Unsubscribe an event callback.
   * @param {string} event
   * @param {Function} callback
   * @returns {this}
   */
  off(event, callback) {
    this._controller.events.off(event, callback);
    return this;
  }

  /**
   * Emit an event on the face event bus.
   * @param {string} event
   * @param {*} [data]
   * @returns {boolean}
   */
  emit(event, data) {
    return this._controller.events.emit(event, data);
  }

  /**
   * Return a cloned snapshot of current target state & metadata.
   * @returns {object}
   */
  getState() {
    return this._controller.state.getPublicSnapshot();
  }

  /**
   * Release all DOM nodes, animation frames, timers, and listeners.
   */
  destroy() {
    this._controller.destroy();
  }
}

/**
 * Convenience factory creating a mounted Neon Face instance.
 * @param {HTMLElement | string} container
 * @param {object} [options]
 * @returns {Face}
 */
export function createFace(container, options) {
  return new Face(container, options);
}
