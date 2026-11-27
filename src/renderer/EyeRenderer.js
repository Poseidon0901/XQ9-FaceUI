const SVG_NS = 'http://www.w3.org/2000/svg';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Renders the two expressive geometric neon eyes as parametric SVG paths.
 * Knows nothing about animation timing or external API calls.
 */
export class EyeRenderer {
  /**
   * @param {SVGGElement} parentGroup
   */
  constructor(parentGroup) {
    this.group = document.createElementNS(SVG_NS, 'g');
    this.group.setAttribute('class', 'neon-face-eyes');

    this.leftPath = document.createElementNS(SVG_NS, 'path');
    this.leftPath.setAttribute('class', 'neon-face-element neon-face-eye neon-face-eye-left');

    this.rightPath = document.createElementNS(SVG_NS, 'path');
    this.rightPath.setAttribute('class', 'neon-face-element neon-face-eye neon-face-eye-right');

    this.group.appendChild(this.leftPath);
    this.group.appendChild(this.rightPath);
    parentGroup.appendChild(this.group);

    this._lastLeftD = '';
    this._lastRightD = '';
  }

  /**
   * Build the SVG path string for a single eye from resolved state parameters.
   * @param {'left' | 'right'} side
   * @param {object} eye
   * @param {{ x: number, y: number }} gaze
   * @param {number} eyeSize
   * @param {number} eyeSpacing
   * @returns {string}
   */
  _buildEyePath(side, eye, gaze, eyeSize, eyeSpacing) {
    const isLeft = side === 'left';
    // 3D perspective foreshortening of inter-eye distance as head turns
    const gazeSpacingMod = 1 - Math.abs(gaze.x) * 0.035;
    const baseSpacingX = 64 * eyeSpacing * gazeSpacingMod;
    const baseY = 16;

    // 2.5D subtle gaze translation & perspective foreshortening
    const gazeShiftX = gaze.x * 26;
    const gazeShiftY = gaze.y * 17;
    const perspectiveScale = isLeft
      ? 1 - Math.max(0, -gaze.x) * 0.045 - Math.max(0, gaze.x) * 0.055
      : 1 - Math.max(0, gaze.x) * 0.045 - Math.max(0, -gaze.x) * 0.055;

    const cx = (isLeft ? -baseSpacingX : baseSpacingX) + gazeShiftX + (eye.offsetX || 0);
    const cy = baseY + gazeShiftY + (eye.offsetY || 0);

    const rx = 31 * eyeSize * (eye.widthScale ?? 1) * perspectiveScale;
    const ryMax = 31 * eyeSize * (eye.heightScale ?? 1);

    // Eyelid-gaze coordination:
    // Looking down naturally lowers upper eyelid; looking up perks aperture open
    const baseOpenness = Math.max(0, eye.openness ?? 1);
    const verticalOpenMult = gaze.y > 0 ? (1 - gaze.y * 0.12) : (1 + (-gaze.y) * 0.06);
    const openness = Math.max(0, baseOpenness * verticalOpenMult);

    const arch = (eye.arch ?? 0) * eyeSize;
    const innerTilt = (eye.innerTilt ?? 0) * eyeSize;
    const outerTilt = (eye.outerTilt ?? 0) * eyeSize;

    // Downward gaze introduces natural eyelid flattening
    const gazeTopFlatten = gaze.y > 0 ? gaze.y * 0.14 : 0;
    const topFlatten = Math.min(1, Math.max(0, (eye.topFlatten ?? 0) + gazeTopFlatten));
    const roundness = Math.min(1, Math.max(0.25, eye.roundness ?? 0.52));

    // Subtle eye tilt follow-through towards gaze direction
    const gazeTilt = (isLeft ? 1 : -1) * gaze.x * 0.9 * eyeSize;
    const leftCornerTilt = (isLeft ? outerTilt : innerTilt) + (isLeft ? gazeTilt : -gazeTilt * 0.5);
    const rightCornerTilt = (isLeft ? innerTilt : outerTilt) + (!isLeft ? gazeTilt : -gazeTilt * 0.5);

    // Arch shifts corners slightly opposite to center so arches read crisply
    const cornerBaseY = -arch * 0.42;
    const archCenterY = arch * 0.62;

    // Slight downward settle when blinking shut for natural eyelid motion
    const closeSettleY = (1 - Math.min(1, openness)) * 3.5 * eyeSize;

    const Lx = cx - rx;
    const Ly = cy + cornerBaseY + leftCornerTilt + closeSettleY;
    const Rx = cx + rx;
    const Ry = cy + cornerBaseY + rightCornerTilt + closeSettleY;
    const midY = cy + archCenterY + closeSettleY;

    // Collapsed single-line stroke when closed / blinking to prevent double-stroke overlap
    if (openness <= 0.025) {
      const handleX = rx * 0.5;
      const ctrlY = midY + arch * 0.25;
      return `M ${Lx.toFixed(2)},${Ly.toFixed(2)} C ${(cx - handleX).toFixed(2)},${ctrlY.toFixed(2)} ${(cx + handleX).toFixed(2)},${ctrlY.toFixed(2)} ${Rx.toFixed(2)},${Ry.toFixed(2)}`;
    }

    const halfGap = openness * ryMax;
    const topLift = halfGap * (1 - topFlatten * 0.34);
    const botDrop = halfGap;

    const Ty = midY - topLift;
    const By = midY + botDrop;

    // Control handle geometry: roundness ~0.50 hits ~0.552 cubic Bezier circle constant
    const baseKx = rx * lerp(0.42, 0.72, roundness);
    const kxTop = baseKx + rx * topFlatten * 0.14;
    const kxBot = baseKx;

    const kyTop = topLift * lerp(0.42, 0.72, roundness) * (1 - topFlatten * 0.25);
    const kyBot = botDrop * lerp(0.42, 0.72, roundness);

    return [
      `M ${Lx.toFixed(2)},${Ly.toFixed(2)}`,
      `C ${Lx.toFixed(2)},${(Ly - kyTop).toFixed(2)} ${(cx - kxTop).toFixed(2)},${Ty.toFixed(2)} ${cx.toFixed(2)},${Ty.toFixed(2)}`,
      `C ${(cx + kxTop).toFixed(2)},${Ty.toFixed(2)} ${Rx.toFixed(2)},${(Ry - kyTop).toFixed(2)} ${Rx.toFixed(2)},${Ry.toFixed(2)}`,
      `C ${Rx.toFixed(2)},${(Ry + kyBot).toFixed(2)} ${(cx + kxBot).toFixed(2)},${By.toFixed(2)} ${cx.toFixed(2)},${By.toFixed(2)}`,
      `C ${(cx - kxBot).toFixed(2)},${By.toFixed(2)} ${Lx.toFixed(2)},${(Ly + kyBot).toFixed(2)} ${Lx.toFixed(2)},${Ly.toFixed(2)}`,
      'Z',
    ].join(' ');
  }

  /**
   * Update eye SVG paths from resolved render state.
   * @param {object} renderState
   */
  render(renderState) {
    const { leftEye, rightEye, gaze, eyeSize, eyeSpacing } = renderState;

    const leftD = this._buildEyePath('left', leftEye, gaze, eyeSize, eyeSpacing);
    if (leftD !== this._lastLeftD) {
      this._lastLeftD = leftD;
      this.leftPath.setAttribute('d', leftD);
    }

    const rightD = this._buildEyePath('right', rightEye, gaze, eyeSize, eyeSpacing);
    if (rightD !== this._lastRightD) {
      this._lastRightD = rightD;
      this.rightPath.setAttribute('d', rightD);
    }
  }

  destroy() {
    this.group.remove();
  }
}
