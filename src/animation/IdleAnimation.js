/**
 * Procedural idle motion driver producing subtle organic breathing,
 * gaze micro-drift, and liveliness layered additively over base user state.
 * Smoothly damps back to zero when disabled so the rAF loop can sleep.
 */
export class IdleAnimation {
  /**
   * @param {{ gazeX: number, gazeY: number, scaleOffset: number, eyeOpenOffset: number }} idleModifier
   */
  constructor(idleModifier) {
    this.idleModifier = idleModifier;
    this.enabled = true;
    this._time = Math.random() * 100; // Desynced natural starting phase
    this._blend = 1; // 1 = active, 0 = settled off
    this._microSaccadeTimer = 1.4 + Math.random() * 1.6;
    this._microSaccadeX = 0;
    this._microSaccadeY = 0;
    this._targetMicroX = 0;
    this._targetMicroY = 0;
  }

  /**
   * Enable or disable subtle idle motion.
   * @param {boolean} enabled
   */
  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  /**
   * Immediately zero out idle offsets (used by stopAnimation / instant reset).
   */
  resetImmediate() {
    this._blend = this.enabled ? 1 : 0;
    this._microSaccadeX = 0;
    this._microSaccadeY = 0;
    this._targetMicroX = 0;
    this._targetMicroY = 0;
    this._microSaccadeTimer = 1.4 + Math.random() * 1.6;
    this.idleModifier.gazeX = 0;
    this.idleModifier.gazeY = 0;
    this.idleModifier.scaleOffset = 0;
    this.idleModifier.eyeOpenOffset = 0;
    this.idleModifier.earLeftDroop = 0;
    this.idleModifier.earRightDroop = 0;
    this.idleModifier.whiskerLeftDroop = 0;
    this.idleModifier.whiskerRightDroop = 0;
  }

  /**
   * True when idle is enabled OR still damping back down to rest.
   * @returns {boolean}
   */
  isActive() {
    return this.enabled || this._blend > 0.001;
  }

  /**
   * Advance procedural idle motion by dt milliseconds.
   * Mutates idleModifier in place to avoid per-frame allocations.
   * @param {number} dt
   */
  step(dt) {
    const dtSec = dt * 0.001;
    const blendRate = dtSec * 3.5;

    if (this.enabled) {
      this._blend = Math.min(1, this._blend + blendRate);
      this._time += dtSec;

      // Fixational micro-saccades: realistic tiny exploratory eye shifts during fixation
      this._microSaccadeTimer -= dtSec;
      if (this._microSaccadeTimer <= 0) {
        this._microSaccadeTimer = 1.3 + Math.random() * 2.2;
        const angle = Math.random() * Math.PI * 2;
        const mag = 0.008 + Math.random() * 0.016;
        this._targetMicroX = Math.cos(angle) * mag;
        this._targetMicroY = Math.sin(angle) * mag * 0.65;
      }
      const saccadeRate = Math.min(1, dtSec * 16);
      this._microSaccadeX += (this._targetMicroX - this._microSaccadeX) * saccadeRate;
      this._microSaccadeY += (this._targetMicroY - this._microSaccadeY) * saccadeRate;
    } else {
      this._blend = Math.max(0, this._blend - blendRate);
      if (this._blend <= 0.001) {
        this._blend = 0;
        this._microSaccadeX = 0;
        this._microSaccadeY = 0;
        this._targetMicroX = 0;
        this._targetMicroY = 0;
        this.idleModifier.gazeX = 0;
        this.idleModifier.gazeY = 0;
        this.idleModifier.scaleOffset = 0;
        this.idleModifier.eyeOpenOffset = 0;
        this.idleModifier.earLeftDroop = 0;
        this.idleModifier.earRightDroop = 0;
        this.idleModifier.whiskerLeftDroop = 0;
        this.idleModifier.whiskerRightDroop = 0;
        return;
      }
    }

    const t = this._time;
    const w = this._blend;

    // Incommensurable smooth sine harmonics for organic non-repetitive micro-drift
    const driftX = (Math.sin(t * 0.43) * 0.65 + Math.sin(t * 1.13 + 1.4) * 0.35) * 0.055;
    const driftY = (Math.sin(t * 0.37 + 0.8) * 0.65 + Math.cos(t * 0.91) * 0.35) * 0.036;
    const breathScale = Math.sin(t * 1.35) * 0.011;
    const microOpen = Math.sin(t * 0.85 + 2.1) * 0.014;
    // Gentle cat ear micro-sway + occasional crisp flick
    const earSway = Math.sin(t * 1.1) * 0.025;
    const flickCycle = Math.pow(Math.max(0, Math.sin(t * 0.47)), 28) * 0.14;
    // Gentle cat whisker micro-twitch & breathing sway
    const whiskerSway = Math.sin(t * 1.35) * 0.035;
    const whiskerTwitch = Math.pow(Math.max(0, Math.sin(t * 0.59 + 1.2)), 24) * 0.1;

    this.idleModifier.gazeX = (driftX + this._microSaccadeX) * w;
    this.idleModifier.gazeY = (driftY + this._microSaccadeY) * w;
    this.idleModifier.scaleOffset = breathScale * w;
    this.idleModifier.eyeOpenOffset = microOpen * w;
    this.idleModifier.earLeftDroop = (earSway + flickCycle) * w;
    this.idleModifier.earRightDroop = -earSway * w;
    this.idleModifier.whiskerLeftDroop = (whiskerSway + whiskerTwitch) * w;
    this.idleModifier.whiskerRightDroop = (whiskerSway - whiskerTwitch * 0.6) * w;
  }
}
