const SVG_NS = 'http://www.w3.org/2000/svg';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Renders the pair of minimalist geometric neon cat ears as parametric SVG paths.
 * Knows nothing about animation timing or external control APIs.
 */
export class EarRenderer {
  /**
   * @param {SVGGElement} parentGroup
   */
  constructor(parentGroup) {
    this.group = document.createElementNS(SVG_NS, 'g');
    this.group.setAttribute('class', 'neon-face-ears');

    this.leftPath = document.createElementNS(SVG_NS, 'path');
    this.leftPath.setAttribute('class', 'neon-face-element neon-face-ear neon-face-ear-left');

    this.rightPath = document.createElementNS(SVG_NS, 'path');
    this.rightPath.setAttribute('class', 'neon-face-element neon-face-ear neon-face-ear-right');

    this.group.appendChild(this.leftPath);
    this.group.appendChild(this.rightPath);
    parentGroup.appendChild(this.group);

    this._lastLeftD = '';
    this._lastRightD = '';
  }

  /**
   * Build the SVG path for a single geometric cat ear with a softly rounded tip.
   * @param {'left' | 'right'} side
   * @param {object} ear
   * @param {{ x: number, y: number }} gaze
   * @param {number} eyeSpacing
   * @returns {string}
   */
  _buildEarPath(side, ear, gaze, eyeSpacing) {
    const dir = side === 'left' ? -1 : 1;
    const spacingShift = (eyeSpacing - 1) * 26;

    // Subtle 2.5D head-follow parallax with gaze
    const gx = gaze.x * 5;
    const gy = gaze.y * 3;

    // Cat ear swivel and attention towards gaze direction
    const isTargetSide = (dir === -1 && gaze.x < 0) || (dir === 1 && gaze.x > 0);
    const sideGazeMag = Math.abs(gaze.x);
    const earPerkFromGaze = isTargetSide ? sideGazeMag * 0.12 : -sideGazeMag * 0.04;
    const earPerkFromVertical = gaze.y < 0 ? (-gaze.y) * 0.08 : -gaze.y * 0.04;

    const perk = (ear.perk ?? 1.0) + earPerkFromGaze + earPerkFromVertical;
    const droop = ear.droop ?? 0;
    const flare = ear.flare ?? 0;
    const roundness = Math.min(0.25, Math.max(0.06, ear.roundness ?? 0.14));

    // Ear tip subtle swivel towards gaze target
    const tipGazeShiftX = gaze.x * 4;
    const tipGazeShiftY = (gaze.y < 0 ? gaze.y * 4 : gaze.y * 2) - (isTargetSide ? sideGazeMag * 2 : 0);

    const ix = dir * (48 + spacingShift + flare * 6) + gx;
    const iy = -34 + droop * 14 + gy;

    const ox = dir * (120 + spacingShift + flare * 24) + gx;
    const oy = -20 + droop * 22 + gy;

    const tx = dir * (102 + spacingShift + flare * 38) + gx + tipGazeShiftX;
    const ty = -102 + (1 - perk) * 32 + droop * 32 + gy + tipGazeShiftY;

    // Rounded apex corner points along incoming inner and outgoing outer edges
    const t1x = lerp(tx, ix, roundness);
    const t1y = lerp(ty, iy, roundness);
    const t2x = lerp(tx, ox, roundness);
    const t2y = lerp(ty, oy, roundness);

    // Gentle organic curve midpoints
    const midInnerX = lerp(ix, t1x, 0.5) - dir * 3;
    const midInnerY = lerp(iy, t1y, 0.5) - 4;
    const midOuterX = lerp(t2x, ox, 0.5) + dir * 7;
    const midOuterY = lerp(t2y, oy, 0.5) - 3;

    return [
      `M ${ix.toFixed(2)},${iy.toFixed(2)}`,
      `Q ${midInnerX.toFixed(2)},${midInnerY.toFixed(2)} ${t1x.toFixed(2)},${t1y.toFixed(2)}`,
      `Q ${tx.toFixed(2)},${ty.toFixed(2)} ${t2x.toFixed(2)},${t2y.toFixed(2)}`,
      `Q ${midOuterX.toFixed(2)},${midOuterY.toFixed(2)} ${ox.toFixed(2)},${oy.toFixed(2)}`,
    ].join(' ');
  }

  /**
   * Update ear SVG paths from resolved render state.
   * @param {object} renderState
   */
  render(renderState) {
    const { leftEar, rightEar, gaze, eyeSpacing } = renderState;

    const leftD = this._buildEarPath('left', leftEar, gaze, eyeSpacing);
    if (leftD !== this._lastLeftD) {
      this._lastLeftD = leftD;
      this.leftPath.setAttribute('d', leftD);
    }

    const rightD = this._buildEarPath('right', rightEar, gaze, eyeSpacing);
    if (rightD !== this._lastRightD) {
      this._lastRightD = rightD;
      this.rightPath.setAttribute('d', rightD);
    }
  }

  destroy() {
    this.group.remove();
  }
}
