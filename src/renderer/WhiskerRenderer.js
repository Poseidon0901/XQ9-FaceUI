const SVG_NS = 'http://www.w3.org/2000/svg';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Trims a quadratic Bézier curve to keep only the outer portion ending at p2.
 * @param {{ x: number, y: number }} p0 Start of full span
 * @param {{ x: number, y: number }} p1 Control of full span
 * @param {{ x: number, y: number }} p2 Outer tip of full span (fixed)
 * @param {number} fraction Length fraction measured inward from outer tip (e.g. 0.45)
 * @returns {{ startX: number, startY: number, ctrlX: number, ctrlY: number, tipX: number, tipY: number }}
 */
function sliceQuadOuter(p0, p1, p2, fraction) {
  const t0 = Math.max(0, Math.min(1, 1 - fraction));
  const q0x = lerp(p0.x, p1.x, t0);
  const q0y = lerp(p0.y, p1.y, t0);
  const q1x = lerp(p1.x, p2.x, t0);
  const q1y = lerp(p1.y, p2.y, t0);

  const startX = lerp(q0x, q1x, t0);
  const startY = lerp(q0y, q1y, t0);

  return {
    startX,
    startY,
    ctrlX: q1x,
    ctrlY: q1y,
    tipX: p2.x,
    tipY: p2.y,
  };
}

/**
 * Renders the pairs of minimalist geometric neon cat whiskers as parametric SVG paths.
 * Knows nothing about animation timing or external control APIs.
 */
export class WhiskerRenderer {
  /**
   * @param {SVGGElement} parentGroup
   */
  constructor(parentGroup) {
    this.group = document.createElementNS(SVG_NS, 'g');
    this.group.setAttribute('class', 'neon-face-whiskers');

    this.leftPath = document.createElementNS(SVG_NS, 'path');
    this.leftPath.setAttribute('class', 'neon-face-element neon-face-whisker neon-face-whisker-left');

    this.rightPath = document.createElementNS(SVG_NS, 'path');
    this.rightPath.setAttribute('class', 'neon-face-element neon-face-whisker neon-face-whisker-right');

    this.group.appendChild(this.leftPath);
    this.group.appendChild(this.rightPath);
    parentGroup.appendChild(this.group);

    this._lastLeftD = '';
    this._lastRightD = '';
  }

  /**
   * Build the SVG path string for 3 whiskers on a cheek from resolved state parameters.
   * @param {'left' | 'right'} side
   * @param {object} whisker
   * @param {{ x: number, y: number }} gaze
   * @param {number} eyeSpacing
   * @param {number} [mouthOpen=0]
   * @returns {string}
   */
  _buildWhiskerPath(side, whisker, gaze, eyeSpacing, mouthOpen = 0) {
    const length = Math.max(0, whisker.length ?? 1.0);
    const fraction = Math.min(1, 0.45 * length);
    if (fraction <= 0.005) {
      return '';
    }

    const dir = side === 'left' ? -1 : 1;
    const spacingShift = (eyeSpacing - 1) * 16;

    // Subtle 2.5D head-follow parallax with gaze
    const gx = gaze.x * 6;
    const gy = gaze.y * 4;

    // Perspective foreshortening: whiskers on turning side fan out, far side compress slightly
    const isTargetSide = (dir === -1 && gaze.x < 0) || (dir === 1 && gaze.x > 0);
    const sideGazeMag = Math.abs(gaze.x);
    const perspectiveScale = 1 + (isTargetSide ? sideGazeMag * 0.12 : -sideGazeMag * 0.14);

    const droop = whisker.droop ?? 0;
    const spread = Math.max(0.2, whisker.spread ?? 1.0);
    const angle = whisker.angle ?? 0;

    // Snout opening reaction
    const mouthDrop = Math.max(0, mouthOpen) * 4;

    // 1. Top Whisker
    const fullLen0 = 86 * perspectiveScale;
    const baseRootX0 = dir * (46 + spacingShift) + gx;
    const baseRootY0 = 62 + gy;
    const p0_0 = { x: baseRootX0, y: baseRootY0 };
    const p2_0 = {
      x: baseRootX0 + dir * fullLen0,
      y: baseRootY0 - (8 * spread) + (droop * 18) + (angle * 0.8),
    };
    const p1_0 = {
      x: baseRootX0 + dir * (fullLen0 * 0.52),
      y: baseRootY0 - (11 * spread) + (droop * 10) + (angle * 0.4),
    };
    const w0 = sliceQuadOuter(p0_0, p1_0, p2_0, fraction);

    // 2. Middle Whisker
    const fullLen1 = 92 * perspectiveScale;
    const baseRootX1 = dir * (50 + spacingShift) + gx;
    const baseRootY1 = 72 + gy;
    const p0_1 = { x: baseRootX1, y: baseRootY1 };
    const p2_1 = {
      x: baseRootX1 + dir * fullLen1,
      y: baseRootY1 + (droop * 22) + (angle * 0.9),
    };
    const p1_1 = {
      x: baseRootX1 + dir * (fullLen1 * 0.48),
      y: baseRootY1 - (2 * spread) + (droop * 12) + (angle * 0.5),
    };
    const w1 = sliceQuadOuter(p0_1, p1_1, p2_1, fraction);

    // 3. Bottom Whisker
    const fullLen2 = 84 * perspectiveScale;
    const baseRootX2 = dir * (47 + spacingShift) + gx;
    const baseRootY2 = 82 + gy + mouthDrop * 0.4;
    const p0_2 = { x: baseRootX2, y: baseRootY2 };
    const p2_2 = {
      x: baseRootX2 + dir * fullLen2,
      y: baseRootY2 + (12 * spread) + (droop * 26) + (angle * 1.0),
    };
    const p1_2 = {
      x: baseRootX2 + dir * (fullLen2 * 0.46),
      y: baseRootY2 + (6 * spread) + (droop * 15) + (angle * 0.5),
    };
    const w2 = sliceQuadOuter(p0_2, p1_2, p2_2, fraction);

    return [
      `M ${w0.startX.toFixed(2)},${w0.startY.toFixed(2)} Q ${w0.ctrlX.toFixed(2)},${w0.ctrlY.toFixed(2)} ${w0.tipX.toFixed(2)},${w0.tipY.toFixed(2)}`,
      `M ${w1.startX.toFixed(2)},${w1.startY.toFixed(2)} Q ${w1.ctrlX.toFixed(2)},${w1.ctrlY.toFixed(2)} ${w1.tipX.toFixed(2)},${w1.tipY.toFixed(2)}`,
      `M ${w2.startX.toFixed(2)},${w2.startY.toFixed(2)} Q ${w2.ctrlX.toFixed(2)},${w2.ctrlY.toFixed(2)} ${w2.tipX.toFixed(2)},${w2.tipY.toFixed(2)}`,
    ].join(' ');
  }

  /**
   * Update whisker SVG paths from resolved render state.
   * @param {object} renderState
   */
  render(renderState) {
    const { leftWhisker, rightWhisker, gaze, eyeSpacing, mouth } = renderState;
    const mouthOpen = mouth?.open ?? 0;

    const leftD = leftWhisker ? this._buildWhiskerPath('left', leftWhisker, gaze, eyeSpacing, mouthOpen) : '';
    if (leftD !== this._lastLeftD) {
      this._lastLeftD = leftD;
      this.leftPath.setAttribute('d', leftD);
    }

    const rightD = rightWhisker ? this._buildWhiskerPath('right', rightWhisker, gaze, eyeSpacing, mouthOpen) : '';
    if (rightD !== this._lastRightD) {
      this._lastRightD = rightD;
      this.rightPath.setAttribute('d', rightD);
    }
  }

  destroy() {
    this.group.remove();
  }
}
