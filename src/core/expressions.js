/**
 * Canonical geometric presets for cat-styled expressions, ears, eyes, and mouth shapes
 * (including the signature `w` / `ω` cat mouth).
 */

export const DEFAULT_EAR_SHAPE = Object.freeze({
  perk: 1.0,
  droop: 0,
  flare: 0,
  roundness: 0.14,
});

export const DEFAULT_EYE_SHAPE = Object.freeze({
  openness: 1.0,
  widthScale: 1.0,
  heightScale: 1.0,
  arch: 0,
  innerTilt: 0,
  outerTilt: 0,
  topFlatten: 0,
  roundness: 0.48,
  offsetX: 0,
  offsetY: 0,
});

export const DEFAULT_MOUTH_SHAPE = Object.freeze({
  curvature: 0.28,
  width: 35,
  open: 0,
  asym: 0,
  roundness: 0.62,
  catness: 1.0,
});

export const DEFAULT_WHISKER_SHAPE = Object.freeze({
  length: 1.0,
  droop: 0,
  spread: 1.0,
  angle: 0,
});

/**
 * Named eye presets usable directly via face.setEyes(preset).
 */
export const EYE_PRESETS = Object.freeze({
  open: { ...DEFAULT_EYE_SHAPE },
  neutral: { ...DEFAULT_EYE_SHAPE },
  closed: {
    ...DEFAULT_EYE_SHAPE,
    openness: 0,
    arch: 3.5,
    roundness: 0.8,
  },
  squint: {
    ...DEFAULT_EYE_SHAPE,
    openness: 0.24,
    widthScale: 1.06,
    heightScale: 0.85,
    arch: 0,
    topFlatten: 0.55,
    roundness: 0.72,
  },
  wide: {
    ...DEFAULT_EYE_SHAPE,
    openness: 1.18,
    widthScale: 1.16,
    heightScale: 1.16,
    arch: -2,
    roundness: 0.48,
    offsetY: -3,
  },
  happy: {
    ...DEFAULT_EYE_SHAPE,
    openness: 0,
    widthScale: 1.04,
    heightScale: 0.9,
    arch: -16,
    innerTilt: 1,
    outerTilt: 1,
    roundness: 0.62,
    offsetY: -2,
  },
  sad: {
    ...DEFAULT_EYE_SHAPE,
    openness: 0.78,
    widthScale: 0.96,
    heightScale: 0.94,
    arch: 4,
    innerTilt: -10,
    outerTilt: 14,
    topFlatten: 0.3,
    roundness: 0.56,
    offsetY: 4,
  },
  angry: {
    ...DEFAULT_EYE_SHAPE,
    openness: 0.68,
    widthScale: 1.04,
    heightScale: 0.9,
    arch: 2,
    innerTilt: 15,
    outerTilt: -11,
    topFlatten: 0.62,
    roundness: 0.52,
    offsetY: 2,
  },
  surprised: {
    ...DEFAULT_EYE_SHAPE,
    openness: 1.18,
    widthScale: 1.16,
    heightScale: 1.16,
    arch: -2,
    roundness: 0.48,
    offsetY: -3,
  },
  sleepy: {
    ...DEFAULT_EYE_SHAPE,
    openness: 0.32,
    widthScale: 1.02,
    heightScale: 0.9,
    arch: 5,
    innerTilt: 2,
    outerTilt: 4,
    topFlatten: 0.85,
    roundness: 0.64,
    offsetY: 5,
  },
});

/**
 * Named mouth presets usable via face.setMouth(shape).
 */
export const MOUTH_PRESETS = Object.freeze({
  w: { ...DEFAULT_MOUTH_SHAPE },
  cat: { ...DEFAULT_MOUTH_SHAPE },
  neutral: { ...DEFAULT_MOUTH_SHAPE },
  smile: {
    curvature: 0.76,
    width: 42,
    open: 0,
    asym: 0,
    roundness: 0.72,
    catness: 1.0,
  },
  happy: {
    curvature: 0.76,
    width: 42,
    open: 0,
    asym: 0,
    roundness: 0.72,
    catness: 1.0,
  },
  frown: {
    curvature: -0.95,
    width: 24,
    open: 0,
    asym: 0,
    roundness: 0.14,
    catness: 0,
  },
  sad: {
    curvature: -0.95,
    width: 24,
    open: 0,
    asym: 0,
    roundness: 0.14,
    catness: 0,
  },
  angry: {
    curvature: -0.95,
    width: 24,
    open: 0,
    asym: 0,
    roundness: 0.14,
    catness: 0,
  },
  open: {
    curvature: 0.0,
    width: 24,
    open: 0.74,
    asym: 0,
    roundness: 0.95,
    catness: 0,
  },
  surprised: {
    curvature: 0.0,
    width: 20,
    open: 0.76,
    asym: 0,
    roundness: 0.96,
    catness: 0,
  },
  o: {
    curvature: 0.0,
    width: 20,
    open: 0.72,
    asym: 0,
    roundness: 0.98,
    catness: 0,
  },
  curious: {
    curvature: 0.34,
    width: 34,
    open: 0,
    asym: 0.62,
    roundness: 0.6,
    catness: 0.92,
  },
  smirk: {
    curvature: 0.38,
    width: 38,
    open: 0,
    asym: 0.75,
    roundness: 0.6,
    catness: 0.85,
  },
  flat: {
    curvature: 0,
    width: 36,
    open: 0,
    asym: 0,
    roundness: 0.4,
    catness: 0,
  },
  line: {
    curvature: 0,
    width: 36,
    open: 0,
    asym: 0,
    roundness: 0.4,
    catness: 0,
  },
  sleepy: {
    curvature: 0.06,
    width: 24,
    open: 0.14,
    asym: 0,
    roundness: 0.85,
    catness: 0.4,
  },
});

/**
 * Full cat-styled expression presets combining ears, eyes, and mouth shape.
 */
export const EXPRESSION_PRESETS = Object.freeze({
  neutral: {
    leftEar: { ...DEFAULT_EAR_SHAPE },
    rightEar: { ...DEFAULT_EAR_SHAPE },
    leftEye: { ...EYE_PRESETS.neutral },
    rightEye: { ...EYE_PRESETS.neutral },
    mouth: { ...MOUTH_PRESETS.neutral },
    leftWhisker: { ...DEFAULT_WHISKER_SHAPE },
    rightWhisker: { ...DEFAULT_WHISKER_SHAPE },
  },
  happy: {
    leftEar: { perk: 1.1, droop: -0.08, flare: 0.05, roundness: 0.14 },
    rightEar: { perk: 1.1, droop: -0.08, flare: 0.05, roundness: 0.14 },
    leftEye: { ...EYE_PRESETS.happy },
    rightEye: { ...EYE_PRESETS.happy },
    mouth: { ...MOUTH_PRESETS.happy },
    leftWhisker: { length: 1.05, droop: -0.15, spread: 1.1, angle: -3 },
    rightWhisker: { length: 1.05, droop: -0.15, spread: 1.1, angle: -3 },
  },
  sad: {
    leftEar: { perk: 0.72, droop: 0.56, flare: 0.36, roundness: 0.18 },
    rightEar: { perk: 0.72, droop: 0.56, flare: 0.36, roundness: 0.18 },
    leftEye: { ...EYE_PRESETS.sad },
    rightEye: { ...EYE_PRESETS.sad },
    mouth: { ...MOUTH_PRESETS.sad },
    leftWhisker: { length: 0.95, droop: 0.45, spread: 0.85, angle: 6 },
    rightWhisker: { length: 0.95, droop: 0.45, spread: 0.85, angle: 6 },
  },
  angry: {
    leftEar: { perk: 0.6, droop: 0.74, flare: 0.46, roundness: 0.12 },
    rightEar: { perk: 0.6, droop: 0.74, flare: 0.46, roundness: 0.12 },
    leftEye: { ...EYE_PRESETS.angry },
    rightEye: { ...EYE_PRESETS.angry },
    mouth: { ...MOUTH_PRESETS.angry },
    leftWhisker: { length: 1.08, droop: -0.1, spread: 0.8, angle: -2 },
    rightWhisker: { length: 1.08, droop: -0.1, spread: 0.8, angle: -2 },
  },
  surprised: {
    leftEar: { perk: 1.24, droop: -0.22, flare: -0.14, roundness: 0.12 },
    rightEar: { perk: 1.24, droop: -0.22, flare: -0.14, roundness: 0.12 },
    leftEye: { ...EYE_PRESETS.surprised },
    rightEye: { ...EYE_PRESETS.surprised },
    mouth: { ...MOUTH_PRESETS.surprised },
    leftWhisker: { length: 1.15, droop: -0.2, spread: 1.35, angle: -4 },
    rightWhisker: { length: 1.15, droop: -0.2, spread: 1.35, angle: -4 },
  },
  curious: {
    leftEar: { perk: 0.88, droop: 0.18, flare: 0.08, roundness: 0.15 },
    rightEar: { perk: 1.16, droop: -0.14, flare: -0.04, roundness: 0.13 },
    leftEye: {
      ...DEFAULT_EYE_SHAPE,
      openness: 0.84,
      widthScale: 0.92,
      heightScale: 0.92,
      arch: 1,
      innerTilt: 3,
      outerTilt: -3,
      topFlatten: 0.22,
      roundness: 0.5,
      offsetY: 3,
    },
    rightEye: {
      ...DEFAULT_EYE_SHAPE,
      openness: 1.12,
      widthScale: 1.08,
      heightScale: 1.08,
      arch: -3,
      innerTilt: -3,
      outerTilt: 2,
      topFlatten: 0,
      roundness: 0.48,
      offsetY: -4,
    },
    mouth: { ...MOUTH_PRESETS.curious },
    leftWhisker: { length: 1.05, droop: -0.15, spread: 1.15, angle: -3 },
    rightWhisker: { length: 0.98, droop: 0.15, spread: 0.95, angle: 3 },
  },
  sleepy: {
    leftEar: { perk: 0.76, droop: 0.38, flare: 0.22, roundness: 0.17 },
    rightEar: { perk: 0.76, droop: 0.38, flare: 0.22, roundness: 0.17 },
    leftEye: { ...EYE_PRESETS.sleepy },
    rightEye: { ...EYE_PRESETS.sleepy },
    mouth: { ...MOUTH_PRESETS.sleepy },
    leftWhisker: { length: 0.92, droop: 0.5, spread: 0.8, angle: 8 },
    rightWhisker: { length: 0.92, droop: 0.5, spread: 0.8, angle: 8 },
  },
});

export const EXPRESSION_NAMES = Object.freeze(Object.keys(EXPRESSION_PRESETS));
export const MOUTH_SHAPE_NAMES = Object.freeze([
  'w',
  'neutral',
  'smile',
  'frown',
  'angry',
  'open',
  'curious',
  'sleepy',
]);
export const EYE_STATE_NAMES = Object.freeze([
  ...Object.keys(EYE_PRESETS),
  'winkLeft',
  'winkRight',
]);
