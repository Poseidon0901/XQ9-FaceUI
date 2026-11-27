import { DEFAULT_EAR_SHAPE, DEFAULT_EYE_SHAPE, DEFAULT_MOUTH_SHAPE, DEFAULT_WHISKER_SHAPE } from './expressions.js';

export const DEFAULT_APPEARANCE = Object.freeze({
  color: '#ffffff',
  glowIntensity: 0.8,
  glowRadius: 18,
  scale: 1.0,
});

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function cloneEar(ear) {
  return { ...ear };
}

function cloneEye(eye) {
  return { ...eye };
}

function cloneMouth(mouth) {
  return { ...mouth };
}

function cloneWhisker(whisker) {
  return { ...whisker };
}

/**
 * Manages logical target state, smoothly interpolated base state,
 * and non-destructive procedural modifiers (blink, idle, talk).
 */
export class StateManager {
  constructor(initialOptions = {}) {
    this.resetImmediate(initialOptions);
  }

  /**
   * Build a clean initial state object.
   * @param {object} [options]
   */
  _createBaseState(options = {}) {
    const color = typeof options.color === 'string' ? options.color : DEFAULT_APPEARANCE.color;
    const glowIntensity = Number.isFinite(options.glowIntensity)
      ? clamp(options.glowIntensity, 0, 2)
      : DEFAULT_APPEARANCE.glowIntensity;
    const glowRadius = Number.isFinite(options.glowRadius)
      ? clamp(options.glowRadius, 0, 80)
      : DEFAULT_APPEARANCE.glowRadius;
    const scale = Number.isFinite(options.scale)
      ? clamp(options.scale, 0.25, 2.5)
      : DEFAULT_APPEARANCE.scale;

    return {
      leftEar: cloneEar(DEFAULT_EAR_SHAPE),
      rightEar: cloneEar(DEFAULT_EAR_SHAPE),
      leftEye: cloneEye(DEFAULT_EYE_SHAPE),
      rightEye: cloneEye(DEFAULT_EYE_SHAPE),
      gaze: { x: 0, y: 0 },
      eyeSize: 1.0,
      eyeSpacing: 1.0,
      mouth: cloneMouth(DEFAULT_MOUTH_SHAPE),
      leftWhisker: cloneWhisker(DEFAULT_WHISKER_SHAPE),
      rightWhisker: cloneWhisker(DEFAULT_WHISKER_SHAPE),
      scale,
      glowIntensity,
      glowRadius,
    };
  }

  /**
   * Immediately reset both current and target states without animation.
   * @param {object} [options]
   */
  resetImmediate(options = {}) {
    this.target = this._createBaseState(options);
    this.current = this._createBaseState(options);

    this.meta = {
      expression: 'neutral',
      mouthShape: 'neutral',
      color: typeof options.color === 'string' ? options.color : DEFAULT_APPEARANCE.color,
      idleEnabled: options.idle !== undefined ? Boolean(options.idle) : true,
      isSleeping: false,
      isTalking: false,
      talkLevel: 0,
      preSleepExpression: 'neutral',
      preSleepIdle: options.idle !== undefined ? Boolean(options.idle) : true,
    };

    this.modifiers = {
      blink: { left: 1, right: 1 },
      idle: {
        gazeX: 0,
        gazeY: 0,
        scaleOffset: 0,
        eyeOpenOffset: 0,
        earLeftDroop: 0,
        earRightDroop: 0,
        whiskerLeftDroop: 0,
        whiskerRightDroop: 0,
      },
      talk: { openBoost: 0, widthScale: 1, curvatureBoost: 0, whiskerSpreadBoost: 0 },
    };

    this.text = {
      visible: false,
      message: '',
      color: null,
      useFaceColor: true,
      duration: 0,
      nonce: 0,
    };
  }

  /**
   * Compose the final render-ready snapshot without mutating base state.
   * @returns {object}
   */
  getRenderState() {
    const { current, modifiers, meta } = this;

    const leftOpen = clamp(
      current.leftEye.openness * modifiers.blink.left + modifiers.idle.eyeOpenOffset,
      0,
      1.45
    );
    const rightOpen = clamp(
      current.rightEye.openness * modifiers.blink.right + modifiers.idle.eyeOpenOffset,
      0,
      1.45
    );

    const gazeX = clamp(current.gaze.x + modifiers.idle.gazeX, -1.2, 1.2);
    const gazeY = clamp(current.gaze.y + modifiers.idle.gazeY, -1.2, 1.2);
    const scale = clamp(current.scale + modifiers.idle.scaleOffset, 0.2, 3.0);

    // Combine baseline mouth openness with live speech modulation smoothly.
    const mouthOpen = clamp(
      Math.max(current.mouth.open, modifiers.talk.openBoost),
      0,
      1.2
    );

    return {
      leftEar: {
        ...current.leftEar,
        droop: current.leftEar.droop + (modifiers.idle.earLeftDroop || 0),
      },
      rightEar: {
        ...current.rightEar,
        droop: current.rightEar.droop + (modifiers.idle.earRightDroop || 0),
      },
      leftEye: {
        ...current.leftEye,
        openness: leftOpen,
      },
      rightEye: {
        ...current.rightEye,
        openness: rightOpen,
      },
      gaze: { x: gazeX, y: gazeY },
      eyeSize: current.eyeSize,
      eyeSpacing: current.eyeSpacing,
      mouth: {
        ...current.mouth,
        width: current.mouth.width * modifiers.talk.widthScale,
        curvature: clamp(current.mouth.curvature + modifiers.talk.curvatureBoost, -1.2, 1.2),
        open: mouthOpen,
      },
      leftWhisker: {
        ...current.leftWhisker,
        droop: current.leftWhisker.droop + (modifiers.idle.whiskerLeftDroop || 0),
        spread: current.leftWhisker.spread + (modifiers.talk.whiskerSpreadBoost || 0),
      },
      rightWhisker: {
        ...current.rightWhisker,
        droop: current.rightWhisker.droop + (modifiers.idle.whiskerRightDroop || 0),
        spread: current.rightWhisker.spread + (modifiers.talk.whiskerSpreadBoost || 0),
      },
      appearance: {
        color: meta.color,
        glowIntensity: current.glowIntensity,
        glowRadius: current.glowRadius,
        scale,
      },
      text: {
        visible: this.text.visible,
        message: this.text.message,
        color: this.text.useFaceColor ? meta.color : this.text.color || meta.color,
        duration: this.text.duration,
        nonce: this.text.nonce,
        speaking: meta.isTalking,
      },
    };
  }

  /**
   * Return a clean, cloned snapshot of public state for external consumers.
   * @returns {object}
   */
  getPublicSnapshot() {
    return {
      expression: this.meta.expression,
      mouthShape: this.meta.mouthShape,
      color: this.meta.color,
      idle: this.meta.idleEnabled,
      sleeping: this.meta.isSleeping,
      talking: this.meta.isTalking,
      talkLevel: this.meta.talkLevel,
      gaze: { ...this.target.gaze },
      eyeSize: this.target.eyeSize,
      eyeSpacing: this.target.eyeSpacing,
      mouthOpen: this.target.mouth.open,
      glowIntensity: this.target.glowIntensity,
      glowRadius: this.target.glowRadius,
      scale: this.target.scale,
      leftEar: cloneEar(this.target.leftEar),
      rightEar: cloneEar(this.target.rightEar),
      leftEye: cloneEye(this.target.leftEye),
      rightEye: cloneEye(this.target.rightEye),
      mouth: cloneMouth(this.target.mouth),
      leftWhisker: cloneWhisker(this.target.leftWhisker),
      rightWhisker: cloneWhisker(this.target.rightWhisker),
      text: {
        visible: this.text.visible,
        message: this.text.message,
        color: this.text.useFaceColor ? this.meta.color : this.text.color || this.meta.color,
      },
    };
  }
}
