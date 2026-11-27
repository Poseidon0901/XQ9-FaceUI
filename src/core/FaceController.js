import { EventEmitter } from './EventEmitter.js';
import { StateManager, DEFAULT_APPEARANCE, clamp } from './StateManager.js';
import {
  DEFAULT_EYE_SHAPE,
  DEFAULT_MOUTH_SHAPE,
  EXPRESSION_PRESETS,
  EYE_PRESETS,
  MOUTH_PRESETS,
} from './expressions.js';
import { FaceRenderer } from '../renderer/FaceRenderer.js';
import { AnimationManager } from '../animation/AnimationManager.js';

const EYE_NUMERIC_KEYS = Object.keys(DEFAULT_EYE_SHAPE);
const MOUTH_SHAPE_KEYS = ['curvature', 'width', 'asym', 'roundness', 'catness', 'tongue'];

/**
 * Coordinates StateManager, AnimationManager, EventEmitter, and FaceRenderer.
 * Performs strict input validation and enforces non-conflicting animation channels.
 */
export class FaceController {
  /**
   * @param {HTMLElement} container
   * @param {object} [options]
   */
  constructor(container, options = {}) {
    this.events = new EventEmitter();
    this.state = new StateManager(options);
    this.renderer = new FaceRenderer(container);

    this._mouthOpenFromShape = false;
    this._destroyed = false;
    this._textTimerId = null;
    this._textResolver = null;
    this._textStartedTalk = false;
    this._textNonce = 0;

    this.animation = new AnimationManager({
      stateManager: this.state,
      events: this.events,
      onRenderFrame: () => this.render(),
    });

    if (options.blink) {
      this.animation.blinkAnimation.configure(options.blink);
    }

    // Apply initial expression if provided
    if (typeof options.expression === 'string') {
      const normalized = options.expression.trim().toLowerCase();
      if (EXPRESSION_PRESETS[normalized]) {
        const preset = EXPRESSION_PRESETS[normalized];
        Object.assign(this.state.target.leftEar, preset.leftEar);
        Object.assign(this.state.current.leftEar, preset.leftEar);
        Object.assign(this.state.target.rightEar, preset.rightEar);
        Object.assign(this.state.current.rightEar, preset.rightEar);
        Object.assign(this.state.target.leftEye, preset.leftEye);
        Object.assign(this.state.current.leftEye, preset.leftEye);
        Object.assign(this.state.target.rightEye, preset.rightEye);
        Object.assign(this.state.current.rightEye, preset.rightEye);
        Object.assign(this.state.target.mouth, preset.mouth);
        Object.assign(this.state.current.mouth, preset.mouth);
        if (preset.leftWhisker) {
          Object.assign(this.state.target.leftWhisker, preset.leftWhisker);
          Object.assign(this.state.current.leftWhisker, preset.leftWhisker);
        }
        if (preset.rightWhisker) {
          Object.assign(this.state.target.rightWhisker, preset.rightWhisker);
          Object.assign(this.state.current.rightWhisker, preset.rightWhisker);
        }
        this.state.meta.expression = normalized;
      }
    }

    this.render();
  }

  /**
   * Render current composed facial state immediately.
   */
  render() {
    if (this._destroyed) return;
    this.renderer.render(this.state.getRenderState());
  }

  // ---------------------------------------------------------------------------
  // Validation Helpers
  // ---------------------------------------------------------------------------

  _warn(method, message, input) {
    console.warn(`[NeonFace.${method}] ${message}`, input);
    this.events.emit('warning', { method, message, input });
  }

  _requireFiniteNumber(method, name, value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      this._warn(method, `Expected "${name}" to be a finite number.`, value);
      return null;
    }
    return value;
  }

  _resolveDuration(options, defaultDuration) {
    if (options && typeof options === 'object' && options.duration !== undefined) {
      if (typeof options.duration === 'number' && Number.isFinite(options.duration)) {
        return clamp(options.duration, 0, 5000);
      }
    }
    return defaultDuration;
  }

  _resolveEasing(options, defaultEasing = 'easeOutCubic') {
    if (options && typeof options === 'object' && options.easing !== undefined) {
      return options.easing;
    }
    return defaultEasing;
  }

  _emitStateChange(changedKeys) {
    this.events.emit('stateChange', {
      changedKeys,
      state: this.state.getPublicSnapshot(),
    });
  }

  _wakeFromSleepIfNeeded() {
    if (!this.state.meta.isSleeping) return false;
    this.state.meta.isSleeping = false;
    this.animation.setSleeping(false);
    this.events.emit('wake', { state: this.state.getPublicSnapshot() });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Eye Controls
  // ---------------------------------------------------------------------------

  blink(options = {}) {
    if (this._destroyed) {
      return Promise.resolve({ completed: false, interrupted: true });
    }
    if (options !== undefined && (typeof options !== 'object' || options === null)) {
      this._warn('blink', 'Options must be an object when provided.', options);
      return Promise.resolve({ completed: false, interrupted: false });
    }
    return this.animation.blink(options);
  }

  blinkBoth(options = {}) {
    if (options !== undefined && (typeof options !== 'object' || options === null)) {
      this._warn('blinkBoth', 'Options must be an object when provided.', options);
      return Promise.resolve({ completed: false, interrupted: false });
    }
    return this.blink({ ...options, eye: 'both' });
  }

  configureBlink(options = {}) {
    if (typeof options !== 'object' || options === null) {
      this._warn('configureBlink', 'Options must be an object.', options);
      return;
    }
    this.animation.blinkAnimation.configure(options);
  }

  _parseSingleEyePatch(method, input) {
    if (typeof input === 'number') {
      if (!Number.isFinite(input)) {
        this._warn(method, 'Eye openness must be a finite number.', input);
        return null;
      }
      return { openness: clamp(input, 0, 1.4) };
    }
    if (typeof input === 'string') {
      const key = input.trim().toLowerCase();
      if (!EYE_PRESETS[key]) {
        this._warn(method, `Unknown eye state "${input}".`, input);
        return null;
      }
      return { ...EYE_PRESETS[key] };
    }
    if (typeof input === 'object' && input !== null) {
      const patch = {};
      for (const prop of EYE_NUMERIC_KEYS) {
        if (input[prop] !== undefined) {
          if (typeof input[prop] !== 'number' || !Number.isFinite(input[prop])) {
            this._warn(method, `Eye property "${prop}" must be a finite number.`, input[prop]);
            return null;
          }
          patch[prop] = prop === 'openness' ? clamp(input[prop], 0, 1.4) : input[prop];
        }
      }
      if (Object.keys(patch).length === 0) {
        this._warn(method, 'Eye state object contained no recognized numeric properties.', input);
        return null;
      }
      return patch;
    }
    this._warn(method, 'Invalid eye state value.', input);
    return null;
  }

  setEyes(state, options = {}) {
    if (this._destroyed) return;

    let leftPatch = null;
    let rightPatch = null;

    if (typeof state === 'string') {
      const key = state.trim();
      const lower = key.toLowerCase();
      if (lower === 'winkleft' || lower === 'wink_left') {
        leftPatch = { ...EYE_PRESETS.closed };
        rightPatch = { ...EYE_PRESETS.open };
      } else if (lower === 'winkright' || lower === 'wink_right') {
        leftPatch = { ...EYE_PRESETS.open };
        rightPatch = { ...EYE_PRESETS.closed };
      } else if (lower === 'curious') {
        leftPatch = { ...EXPRESSION_PRESETS.curious.leftEye };
        rightPatch = { ...EXPRESSION_PRESETS.curious.rightEye };
      } else {
        const parsed = this._parseSingleEyePatch('setEyes', state);
        if (!parsed) return;
        leftPatch = parsed;
        rightPatch = { ...parsed };
      }
    } else if (typeof state === 'object' && state !== null && ('left' in state || 'right' in state)) {
      if (state.left !== undefined) {
        leftPatch = this._parseSingleEyePatch('setEyes', state.left);
        if (!leftPatch) return;
      }
      if (state.right !== undefined) {
        rightPatch = this._parseSingleEyePatch('setEyes', state.right);
        if (!rightPatch) return;
      }
    } else {
      const parsed = this._parseSingleEyePatch('setEyes', state);
      if (!parsed) return;
      leftPatch = parsed;
      rightPatch = { ...parsed };
    }

    this._wakeFromSleepIfNeeded();

    const duration = this._resolveDuration(options, 220);
    const easing = this._resolveEasing(options, 'easeOutCubic');
    const changed = [];

    if (leftPatch) {
      Object.assign(this.state.target.leftEye, leftPatch);
      this.animation.runTransition({
        channel: 'leftEye',
        targetObject: this.state.current.leftEye,
        toValues: { ...this.state.target.leftEye },
        duration,
        easing,
      });
      changed.push('leftEye');
    }

    if (rightPatch) {
      Object.assign(this.state.target.rightEye, rightPatch);
      this.animation.runTransition({
        channel: 'rightEye',
        targetObject: this.state.current.rightEye,
        toValues: { ...this.state.target.rightEye },
        duration,
        easing,
      });
      changed.push('rightEye');
    }

    if (changed.length > 0) {
      this._emitStateChange(changed);
    }
  }

  lookAt(x, y, options = {}) {
    if (this._destroyed) return;
    const nx = this._requireFiniteNumber('lookAt', 'x', x);
    const ny = this._requireFiniteNumber('lookAt', 'y', y);
    if (nx === null || ny === null) return;

    const clampedX = clamp(nx, -1, 1);
    const clampedY = clamp(ny, -1, 1);

    const prevX = this.state.current.gaze.x;
    const prevY = this.state.current.gaze.y;
    const dist = Math.hypot(clampedX - prevX, clampedY - prevY);

    this.state.target.gaze.x = clampedX;
    this.state.target.gaze.y = clampedY;

    // Biologically-informed adaptive saccade duration based on distance
    const defaultDuration = Math.round(Math.min(320, Math.max(90, 110 + dist * 95)));
    const duration = this._resolveDuration(options, defaultDuration);
    const easing = this._resolveEasing(options, 'saccade');

    // Natural coordinated blink on significant gaze shifts across the visual field
    const shouldBlink =
      options.blink !== false &&
      dist >= 0.65 &&
      duration >= 100 &&
      this.state.meta.idleEnabled &&
      !this.state.meta.isSleeping &&
      !this.animation.isBlinking();

    if (shouldBlink) {
      const blinkDuration = Math.min(200, Math.max(130, Math.round(duration * 0.85)));
      this.animation.blink({
        duration: blinkDuration,
        intensity: 0.72,
        _autonomous: true,
      });
    }

    this.animation.runTransition({
      channel: 'gaze',
      targetObject: this.state.current.gaze,
      toValues: { x: clampedX, y: clampedY },
      duration,
      easing,
    });

    this._emitStateChange(['gaze']);
  }

  setEyeSize(size, options = {}) {
    if (this._destroyed) return;
    const val = this._requireFiniteNumber('setEyeSize', 'size', size);
    if (val === null) return;

    const clamped = clamp(val, 0.4, 2.0);
    this.state.target.eyeSize = clamped;

    this.animation.runTransition({
      channel: 'eyeSize',
      targetObject: this.state.current,
      toValues: { eyeSize: clamped },
      duration: this._resolveDuration(options, 220),
      easing: this._resolveEasing(options),
    });

    this._emitStateChange(['eyeSize']);
  }

  setEyeSpacing(spacing, options = {}) {
    if (this._destroyed) return;
    const val = this._requireFiniteNumber('setEyeSpacing', 'spacing', spacing);
    if (val === null) return;

    const clamped = clamp(val, 0.5, 1.8);
    this.state.target.eyeSpacing = clamped;

    this.animation.runTransition({
      channel: 'eyeSpacing',
      targetObject: this.state.current,
      toValues: { eyeSpacing: clamped },
      duration: this._resolveDuration(options, 220),
      easing: this._resolveEasing(options),
    });

    this._emitStateChange(['eyeSpacing']);
  }

  // ---------------------------------------------------------------------------
  // Mouth & Speech Controls
  // ---------------------------------------------------------------------------

  setMouth(shape, options = {}) {
    if (this._destroyed) return;

    let patch = null;
    let shapeName = this.state.meta.mouthShape;
    let explicitOpen = undefined;

    if (typeof shape === 'string') {
      const normalized = shape.trim().toLowerCase();
      if (!MOUTH_PRESETS[normalized]) {
        this._warn('setMouth', `Unknown mouth shape "${shape}".`, shape);
        return;
      }
      const preset = MOUTH_PRESETS[normalized];
      patch = {
        curvature: preset.curvature,
        width: preset.width,
        asym: preset.asym,
        roundness: preset.roundness,
        catness: preset.catness ?? 0,
        tongue: preset.tongue ?? 0,
      };
      shapeName = normalized === 'cat' ? 'w'
        : normalized === 'happy' ? 'smile'
        : normalized === 'sad' ? 'frown'
        : normalized === 'surprised' || normalized === 'o' ? 'open'
        : normalized === 'line' ? 'flat'
        : normalized === 'smirk' ? 'curious'
        : normalized;

      const isOpenShape = normalized === 'open' || normalized === 'surprised' || normalized === 'o';
      if (isOpenShape) {
        explicitOpen = preset.open;
        this._mouthOpenFromShape = true;
      } else if (normalized === 'sleepy') {
        explicitOpen = preset.open;
        this._mouthOpenFromShape = false;
      } else if (this._mouthOpenFromShape) {
        explicitOpen = preset.open;
        this._mouthOpenFromShape = false;
      }
    } else if (typeof shape === 'object' && shape !== null) {
      patch = {};
      for (const key of MOUTH_SHAPE_KEYS) {
        if (shape[key] !== undefined) {
          if (typeof shape[key] !== 'number' || !Number.isFinite(shape[key])) {
            this._warn('setMouth', `Mouth property "${key}" must be a finite number.`, shape[key]);
            return;
          }
          patch[key] = key === 'tongue' ? clamp(shape[key], 0, 1) : shape[key];
        }
      }
      if (shape.open !== undefined) {
        if (typeof shape.open !== 'number' || !Number.isFinite(shape.open)) {
          this._warn('setMouth', 'Mouth property "open" must be a finite number.', shape.open);
          return;
        }
        explicitOpen = clamp(shape.open, 0, 1);
      }
      if (Object.keys(patch).length === 0 && explicitOpen === undefined) {
        this._warn('setMouth', 'Mouth shape object had no recognized properties.', shape);
        return;
      }
      shapeName = 'custom';
    } else {
      this._warn('setMouth', 'Mouth shape must be a preset name or descriptor object.', shape);
      return;
    }

    this.state.meta.mouthShape = shapeName;
    const duration = this._resolveDuration(options, 220);
    const easing = this._resolveEasing(options);

    if (patch && Object.keys(patch).length > 0) {
      Object.assign(this.state.target.mouth, patch);
      const toValues = {};
      for (const key of Object.keys(patch)) {
        toValues[key] = this.state.target.mouth[key];
      }
      this.animation.runTransition({
        channel: 'mouthShape',
        targetObject: this.state.current.mouth,
        toValues,
        duration,
        easing,
      });
    }

    const changed = ['mouthShape'];
    if (explicitOpen !== undefined) {
      this.state.target.mouth.open = explicitOpen;
      this.animation.runTransition({
        channel: 'mouthOpen',
        targetObject: this.state.current.mouth,
        toValues: { open: explicitOpen },
        duration,
        easing,
      });
      changed.push('mouthOpen');
    }

    this._emitStateChange(changed);
  }

  setMouthOpen(value, options = {}) {
    if (this._destroyed) return;
    const val = this._requireFiniteNumber('setMouthOpen', 'value', value);
    if (val === null) return;

    const clamped = clamp(val, 0, 1);
    this._mouthOpenFromShape = false;

    // Prevent active speech modulation from fighting explicit mouthOpen control
    if (this.state.meta.isTalking) {
      this.state.meta.isTalking = false;
      this.state.meta.talkLevel = 0;
      this.animation.stopTalk();
      this.events.emit('talkStop', { reason: 'manualOverride' });
    }

    this.state.target.mouth.open = clamped;
    this.animation.runTransition({
      channel: 'mouthOpen',
      targetObject: this.state.current.mouth,
      toValues: { open: clamped },
      duration: this._resolveDuration(options, 140),
      easing: this._resolveEasing(options),
    });

    this._emitStateChange(['mouthOpen']);
  }

  talk(level = 0.6) {
    if (this._destroyed) return;
    const val = this._requireFiniteNumber('talk', 'level', level);
    if (val === null) return;

    const clamped = clamp(val, 0, 1);
    if (clamped <= 0.001) {
      this.stopTalking();
      return;
    }

    this._wakeFromSleepIfNeeded();
    const wasTalking = this.state.meta.isTalking;
    this.state.meta.isTalking = true;
    this.state.meta.talkLevel = clamped;
    this.animation.startTalk(clamped);

    if (!wasTalking) {
      this.events.emit('talkStart', { level: clamped });
    }
    this._emitStateChange(['talking', 'talkLevel']);
  }

  stopTalking() {
    if (this._destroyed) return;
    const wasTalking = this.state.meta.isTalking;
    this.state.meta.isTalking = false;
    this.state.meta.talkLevel = 0;
    this._textStartedTalk = false;
    this.animation.stopTalk();

    if (wasTalking) {
      this.events.emit('talkStop', { reason: 'stopTalking' });
      this._emitStateChange(['talking', 'talkLevel']);
    }
  }

  _cancelActiveText({ keepTalking = false, silent = false } = {}) {
    if (this._textTimerId !== null) {
      clearTimeout(this._textTimerId);
      this._textTimerId = null;
    }

    const hadText = this.state.text.visible;
    const prevMsg = this.state.text.message;
    this.state.text.visible = false;
    this.state.text.message = '';
    this.state.text.color = null;
    this.state.text.useFaceColor = true;
    this.state.text.duration = 0;

    if (!keepTalking && this._textStartedTalk) {
      this._textStartedTalk = false;
      this.stopTalking();
    }

    if (this._textResolver) {
      const resolve = this._textResolver;
      this._textResolver = null;
      resolve({ shown: hadText, text: prevMsg, interrupted: true });
    }

    if (hadText && !silent) {
      this.render();
      this.events.emit('textEnd', { text: prevMsg, interrupted: true });
      this._emitStateChange(['text']);
    }
  }

  showText(msg, duration = 1000, color, speak = true) {
    if (this._destroyed) {
      return Promise.resolve({ shown: false });
    }

    if (msg === undefined || msg === null) {
      return Promise.resolve({ shown: false });
    }
    if (typeof msg !== 'string') {
      this._warn('showText', 'Message must be a string.', msg);
      return Promise.resolve({ shown: false });
    }
    if (!msg.trim()) {
      return Promise.resolve({ shown: false });
    }

    let resolvedDuration = 1000;
    if (duration !== undefined && duration !== null && duration !== '') {
      if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
        this._warn('showText', 'Duration must be a finite positive number (ms).', duration);
        return Promise.resolve({ shown: false });
      }
      resolvedDuration = clamp(duration, 50, 60000);
    }

    let useFaceColor = true;
    let resolvedColor = this.state.meta.color;
    if (color !== undefined && color !== null && !(typeof color === 'string' && !color.trim())) {
      if (typeof color === 'string' && this.renderer.isValidColor(color)) {
        useFaceColor = false;
        resolvedColor = color.trim();
      } else {
        this._warn('showText', 'Invalid CSS color string; falling back to face color.', color);
      }
    }

    const shouldSpeak = speak === undefined ? true : Boolean(speak);

    // Replace any active showText cleanly without leaving stale timers
    this._cancelActiveText({ keepTalking: shouldSpeak, silent: true });

    this._textNonce += 1;
    this.state.text.visible = true;
    this.state.text.message = msg;
    this.state.text.color = resolvedColor;
    this.state.text.useFaceColor = useFaceColor;
    this.state.text.duration = resolvedDuration;
    this.state.text.nonce = this._textNonce;

    if (shouldSpeak) {
      this._textStartedTalk = true;
      this.talk(0.65);
    } else if (this._textStartedTalk) {
      this._textStartedTalk = false;
      this.stopTalking();
    }

    this.render();
    this.events.emit('textStart', {
      text: msg,
      duration: resolvedDuration,
      color: resolvedColor,
      speak: shouldSpeak,
    });
    this._emitStateChange(['text']);

    return new Promise((resolve) => {
      this._textResolver = resolve;
      this._textTimerId = setTimeout(() => {
        this._textTimerId = null;
        this._textResolver = null;
        if (this._destroyed) {
          resolve({ shown: true, text: msg, interrupted: true });
          return;
        }

        this.state.text.visible = false;
        this.state.text.message = '';
        this.state.text.color = null;
        this.state.text.useFaceColor = true;
        this.state.text.duration = 0;

        if (this._textStartedTalk) {
          this._textStartedTalk = false;
          this.stopTalking();
        }

        this.render();
        this.events.emit('textEnd', { text: msg, interrupted: false });
        this._emitStateChange(['text']);
        resolve({ shown: true, text: msg, interrupted: false });
      }, resolvedDuration);
    });
  }

  // ---------------------------------------------------------------------------
  // Whisker Controls
  // ---------------------------------------------------------------------------

  _parseWhiskerPatch(input, current) {
    if (typeof input === 'number') {
      if (!Number.isFinite(input)) return null;
      return { length: clamp(input, 0, 2.5) };
    }
    if (!input || typeof input !== 'object') return null;
    const patch = {};
    if (Number.isFinite(input.length)) patch.length = clamp(input.length, 0, 2.5);
    if (Number.isFinite(input.droop)) patch.droop = clamp(input.droop, -1.5, 1.5);
    if (Number.isFinite(input.spread)) patch.spread = clamp(input.spread, 0.2, 2.5);
    if (Number.isFinite(input.angle)) patch.angle = clamp(input.angle, -45, 45);
    return Object.keys(patch).length > 0 ? patch : null;
  }

  /**
   * Set whisker configuration (numeric length, object descriptor, or { left, right } map).
   * @param {number | object} shape
   * @param {object} [options]
   */
  setWhiskers(shape, options = {}) {
    if (this._destroyed) return;
    this._wakeFromSleepIfNeeded();

    let leftTarget = null;
    let rightTarget = null;

    if (typeof shape === 'number') {
      const val = this._requireFiniteNumber('setWhiskers', 'length', shape);
      if (val === null) return;
      const length = clamp(val, 0, 2.5);
      leftTarget = { ...this.state.target.leftWhisker, length };
      rightTarget = { ...this.state.target.rightWhisker, length };
    } else if (shape && typeof shape === 'object') {
      if (shape.left !== undefined || shape.right !== undefined) {
        if (shape.left) {
          const p = this._parseWhiskerPatch(shape.left, this.state.target.leftWhisker);
          if (p) leftTarget = { ...this.state.target.leftWhisker, ...p };
        }
        if (shape.right) {
          const p = this._parseWhiskerPatch(shape.right, this.state.target.rightWhisker);
          if (p) rightTarget = { ...this.state.target.rightWhisker, ...p };
        }
      } else {
        const patch = this._parseWhiskerPatch(shape, this.state.target.leftWhisker);
        if (patch) {
          leftTarget = { ...this.state.target.leftWhisker, ...patch };
          rightTarget = { ...this.state.target.rightWhisker, ...patch };
        }
      }
    } else {
      this._warn('setWhiskers', 'Expected a number or object descriptor for whiskers.', shape);
      return;
    }

    const duration = this._resolveDuration(options, 240);
    const easing = this._resolveEasing(options, 'easeOutCubic');
    const changed = [];

    if (leftTarget) {
      Object.assign(this.state.target.leftWhisker, leftTarget);
      this.animation.runTransition({
        channel: 'leftWhisker',
        targetObject: this.state.current.leftWhisker,
        toValues: { ...leftTarget },
        duration,
        easing,
      });
      changed.push('leftWhisker');
    }

    if (rightTarget) {
      Object.assign(this.state.target.rightWhisker, rightTarget);
      this.animation.runTransition({
        channel: 'rightWhisker',
        targetObject: this.state.current.rightWhisker,
        toValues: { ...rightTarget },
        duration,
        easing,
      });
      changed.push('rightWhisker');
    }

    if (changed.length > 0) {
      this._emitStateChange(changed);
    }
  }

  // ---------------------------------------------------------------------------
  // Expressions
  // ---------------------------------------------------------------------------

  expression(name, options = {}) {
    if (this._destroyed) {
      return Promise.resolve({ completed: false, interrupted: true });
    }
    if (typeof name !== 'string' || !name.trim()) {
      this._warn('expression', 'Expression name must be a non-empty string.', name);
      return Promise.resolve({ completed: false, interrupted: false });
    }

    const normalized = name.trim().toLowerCase();
    const preset = EXPRESSION_PRESETS[normalized];
    if (!preset) {
      this._warn(
        'expression',
        `Unknown expression "${name}". Valid presets: ${Object.keys(EXPRESSION_PRESETS).join(', ')}.`,
        name
      );
      return Promise.resolve({ completed: false, interrupted: false });
    }

    const previous = this.state.meta.expression;
    this._wakeFromSleepIfNeeded();

    const duration = this._resolveDuration(options, 320);
    const easing = this._resolveEasing(
      options,
      normalized === 'surprised' ? 'easeOutBack' : 'easeInOutCubic'
    );
    const preserveEyes = Boolean(options?.preserveEyes);
    const preserveMouth = Boolean(options?.preserveMouth);

    const promises = [];
    const changed = ['expression'];
    this.state.meta.expression = normalized;

    if (!preserveEyes) {
      Object.assign(this.state.target.leftEar, preset.leftEar);
      Object.assign(this.state.target.rightEar, preset.rightEar);
      Object.assign(this.state.target.leftEye, preset.leftEye);
      Object.assign(this.state.target.rightEye, preset.rightEye);
      promises.push(
        this.animation.runTransition({
          channel: 'leftEar',
          targetObject: this.state.current.leftEar,
          toValues: { ...preset.leftEar },
          duration,
          easing,
        }),
        this.animation.runTransition({
          channel: 'rightEar',
          targetObject: this.state.current.rightEar,
          toValues: { ...preset.rightEar },
          duration,
          easing,
        }),
        this.animation.runTransition({
          channel: 'leftEye',
          targetObject: this.state.current.leftEye,
          toValues: { ...preset.leftEye },
          duration,
          easing,
        }),
        this.animation.runTransition({
          channel: 'rightEye',
          targetObject: this.state.current.rightEye,
          toValues: { ...preset.rightEye },
          duration,
          easing,
        })
      );
      changed.push('leftEar', 'rightEar', 'leftEye', 'rightEye');
    }

    if (!preserveMouth) {
      Object.assign(this.state.target.mouth, preset.mouth);
      this.state.meta.mouthShape =
        normalized === 'happy' ? 'smile'
        : normalized === 'sad' ? 'frown'
        : normalized === 'surprised' ? 'open'
        : normalized;
      this._mouthOpenFromShape = true;

      promises.push(
        this.animation.runTransition({
          channel: 'mouthShape',
          targetObject: this.state.current.mouth,
          toValues: {
            curvature: preset.mouth.curvature,
            width: preset.mouth.width,
            asym: preset.mouth.asym,
            roundness: preset.mouth.roundness,
            catness: preset.mouth.catness ?? 0,
            tongue: preset.mouth.tongue ?? 0,
          },
          duration,
          easing,
        }),
        this.animation.runTransition({
          channel: 'mouthOpen',
          targetObject: this.state.current.mouth,
          toValues: { open: preset.mouth.open },
          duration,
          easing,
        })
      );
      if (preset.leftWhisker) {
        Object.assign(this.state.target.leftWhisker, preset.leftWhisker);
        promises.push(
          this.animation.runTransition({
            channel: 'leftWhisker',
            targetObject: this.state.current.leftWhisker,
            toValues: { ...preset.leftWhisker },
            duration,
            easing,
          })
        );
      }
      if (preset.rightWhisker) {
        Object.assign(this.state.target.rightWhisker, preset.rightWhisker);
        promises.push(
          this.animation.runTransition({
            channel: 'rightWhisker',
            targetObject: this.state.current.rightWhisker,
            toValues: { ...preset.rightWhisker },
            duration,
            easing,
          })
        );
      }
      changed.push('mouthShape', 'mouthOpen', 'leftWhisker', 'rightWhisker');
    }

    this.events.emit('expressionChange', {
      expression: normalized,
      previous,
      options: { duration, preserveEyes, preserveMouth },
    });
    this._emitStateChange(changed);

    return Promise.all(promises).then((results) => ({
      expression: normalized,
      completed: results.every((r) => r.completed),
      interrupted: results.some((r) => r.interrupted),
    }));
  }

  // ---------------------------------------------------------------------------
  // Animation & Lifecycle Controls
  // ---------------------------------------------------------------------------

  idle(enabled = true) {
    if (this._destroyed) return;
    if (typeof enabled !== 'boolean') {
      this._warn('idle', 'Expected boolean for idle(enabled).', enabled);
      return;
    }

    this.state.meta.idleEnabled = enabled;
    if (!this.state.meta.isSleeping) {
      this.animation.setIdle(enabled);
    }
    this._emitStateChange(['idle']);
  }

  sleep(options = {}) {
    if (this._destroyed) {
      return Promise.resolve({ completed: false, interrupted: true });
    }

    if (!this.state.meta.isSleeping) {
      this.state.meta.preSleepExpression = this.state.meta.expression;
      this.state.meta.preSleepIdle = this.state.meta.idleEnabled;
    }

    this.state.meta.isSleeping = true;
    this.state.meta.isTalking = false;
    this.state.meta.talkLevel = 0;
    this._cancelActiveText({ silent: true });
    this.animation.setSleeping(true);

    const duration = this._resolveDuration(options, 450);
    const easing = this._resolveEasing(options, 'easeInOutCubic');

    const closedEye = { ...EYE_PRESETS.closed };
    const restEar = { perk: 0.68, droop: 0.52, flare: 0.3, roundness: 0.17 };
    const restWhisker = { length: 0.92, droop: 0.45, spread: 0.82, angle: 6 };
    const calmMouth = {
      ...DEFAULT_MOUTH_SHAPE,
      curvature: 0.15,
      width: 28,
      open: 0,
      catness: 0.65,
    };

    Object.assign(this.state.target.leftEar, restEar);
    Object.assign(this.state.target.rightEar, restEar);
    Object.assign(this.state.target.leftWhisker, restWhisker);
    Object.assign(this.state.target.rightWhisker, restWhisker);
    Object.assign(this.state.target.leftEye, closedEye);
    Object.assign(this.state.target.rightEye, closedEye);
    Object.assign(this.state.target.mouth, calmMouth);
    this.state.target.gaze.x = 0;
    this.state.target.gaze.y = 0.08;

    this.events.emit('sleep', { state: this.state.getPublicSnapshot() });
    this._emitStateChange(['sleeping', 'leftEar', 'rightEar', 'leftWhisker', 'rightWhisker', 'leftEye', 'rightEye', 'mouthShape', 'mouthOpen', 'gaze']);

    return Promise.all([
      this.animation.runTransition({
        channel: 'leftEar',
        targetObject: this.state.current.leftEar,
        toValues: restEar,
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'rightEar',
        targetObject: this.state.current.rightEar,
        toValues: restEar,
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'leftWhisker',
        targetObject: this.state.current.leftWhisker,
        toValues: restWhisker,
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'rightWhisker',
        targetObject: this.state.current.rightWhisker,
        toValues: restWhisker,
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'leftEye',
        targetObject: this.state.current.leftEye,
        toValues: closedEye,
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'rightEye',
        targetObject: this.state.current.rightEye,
        toValues: closedEye,
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'mouthShape',
        targetObject: this.state.current.mouth,
        toValues: {
          curvature: calmMouth.curvature,
          width: calmMouth.width,
          asym: calmMouth.asym,
          roundness: calmMouth.roundness,
          catness: calmMouth.catness,
          tongue: calmMouth.tongue ?? 0,
        },
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'mouthOpen',
        targetObject: this.state.current.mouth,
        toValues: { open: 0 },
        duration,
        easing,
      }),
      this.animation.runTransition({
        channel: 'gaze',
        targetObject: this.state.current.gaze,
        toValues: { x: 0, y: 0.08 },
        duration,
        easing,
      }),
    ]).then((results) => ({
      completed: results.every((r) => r.completed),
      interrupted: results.some((r) => r.interrupted),
    }));
  }

  wake(options = {}) {
    if (this._destroyed) {
      return Promise.resolve({ completed: false, interrupted: true });
    }

    const wasSleeping = this.state.meta.isSleeping;
    this.state.meta.isSleeping = false;
    this.state.meta.idleEnabled = this.state.meta.preSleepIdle ?? true;
    this.animation.setSleeping(false);

    const targetExpr = this.state.meta.preSleepExpression || 'neutral';
    const duration = this._resolveDuration(options, 360);

    this.state.target.gaze.x = 0;
    this.state.target.gaze.y = 0;
    this.animation.runTransition({
      channel: 'gaze',
      targetObject: this.state.current.gaze,
      toValues: { x: 0, y: 0 },
      duration,
      easing: 'easeOutCubic',
    });

    if (wasSleeping) {
      this.events.emit('wake', { expression: targetExpr });
    }

    return this.expression(targetExpr, { duration, ...options });
  }

  stopAnimation() {
    if (this._destroyed) return;
    this._cancelActiveText({ silent: true });
    this.state.meta.idleEnabled = false;
    this.state.meta.isTalking = false;
    this.state.meta.talkLevel = 0;
    this.animation.stopAll();
    this._emitStateChange(['idle', 'talking', 'text']);
  }

  reset(options = {}) {
    if (this._destroyed) return;

    const immediate = Boolean(options?.immediate);
    const idleEnabled = options?.idle !== undefined ? Boolean(options.idle) : true;
    const prevExpression = this.state.meta.expression;

    this._cancelActiveText({ silent: true });

    if (immediate) {
      this.animation.stopAll();
      this.state.resetImmediate({ idle: idleEnabled });
      this.animation.setIdle(idleEnabled);
      this.render();
      if (prevExpression !== 'neutral') {
        this.events.emit('expressionChange', {
          expression: 'neutral',
          previous: prevExpression,
          options: { duration: 0 },
        });
      }
      this._emitStateChange(['reset']);
      return;
    }

    this.stopTalking();
    this.state.meta.isSleeping = false;
    this.state.meta.idleEnabled = idleEnabled;
    this.state.meta.color = DEFAULT_APPEARANCE.color;
    this.state.meta.mouthShape = 'neutral';
    this._mouthOpenFromShape = false;

    this.animation.setSleeping(false);
    this.animation.setIdle(idleEnabled);

    const duration = this._resolveDuration(options, 340);

    this.lookAt(0, 0, { duration });
    this.setEyeSize(1.0, { duration });
    this.setEyeSpacing(1.0, { duration });
    this.setGlow(DEFAULT_APPEARANCE.glowIntensity, { duration });
    this.setGlowRadius(DEFAULT_APPEARANCE.glowRadius, { duration });
    this.setScale(DEFAULT_APPEARANCE.scale, { duration });
    this.expression('neutral', { duration });
    this.render();
  }

  // ---------------------------------------------------------------------------
  // Appearance Controls
  // ---------------------------------------------------------------------------

  setColor(color) {
    if (this._destroyed) return;
    if (typeof color !== 'string' || !this.renderer.isValidColor(color)) {
      this._warn('setColor', 'Invalid CSS color string.', color);
      return;
    }

    this.state.meta.color = color.trim();
    this.render();
    this._emitStateChange(['color']);
  }

  setGlow(intensity, options = {}) {
    if (this._destroyed) return;
    const val = this._requireFiniteNumber('setGlow', 'intensity', intensity);
    if (val === null) return;

    const clamped = clamp(val, 0, 2);
    this.state.target.glowIntensity = clamped;

    this.animation.runTransition({
      channel: 'glowIntensity',
      targetObject: this.state.current,
      toValues: { glowIntensity: clamped },
      duration: this._resolveDuration(options, 160),
      easing: this._resolveEasing(options),
    });

    this._emitStateChange(['glowIntensity']);
  }

  setGlowRadius(radius, options = {}) {
    if (this._destroyed) return;
    const val = this._requireFiniteNumber('setGlowRadius', 'radius', radius);
    if (val === null) return;

    const clamped = clamp(val, 0, 80);
    this.state.target.glowRadius = clamped;

    this.animation.runTransition({
      channel: 'glowRadius',
      targetObject: this.state.current,
      toValues: { glowRadius: clamped },
      duration: this._resolveDuration(options, 160),
      easing: this._resolveEasing(options),
    });

    this._emitStateChange(['glowRadius']);
  }

  setScale(scale, options = {}) {
    if (this._destroyed) return;
    const val = this._requireFiniteNumber('setScale', 'scale', scale);
    if (val === null) return;

    const clamped = clamp(val, 0.25, 2.5);
    this.state.target.scale = clamped;

    this.animation.runTransition({
      channel: 'scale',
      targetObject: this.state.current,
      toValues: { scale: clamped },
      duration: this._resolveDuration(options, 200),
      easing: this._resolveEasing(options),
    });

    this._emitStateChange(['scale']);
  }

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------

  destroy() {
    if (this._destroyed) return;
    this._cancelActiveText({ silent: true });
    this._destroyed = true;
    this.animation.destroy();
    this.renderer.destroy();
    this.events.removeAllListeners();
  }
}
