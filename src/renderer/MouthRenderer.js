const SVG_NS = 'http://www.w3.org/2000/svg';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function evalCubic(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return mt2 * mt * p0 + 3 * mt2 * t * p1 + 3 * mt * t2 * p2 + t2 * t * p3;
}

/**
 * Renders the expressive geometric neon mouth as a continuous parametric SVG path,
 * smoothly blending between standard curves, `^` caret frowns, open cavity shapes,
 * and the cat `w` (`ω`) mouth at both low and high mouth openings.
 */
export class MouthRenderer {
  /**
   * @param {SVGGElement} parentGroup
   */
  constructor(parentGroup) {
    this.group = document.createElementNS(SVG_NS, 'g');
    this.group.setAttribute('class', 'neon-face-mouth-group');

    this.path = document.createElementNS(SVG_NS, 'path');
    this.path.setAttribute('class', 'neon-face-element neon-face-mouth');

    this.group.appendChild(this.path);
    parentGroup.appendChild(this.group);

    this._lastD = '';
  }

  /**
   * Build the SVG path string for the mouth from resolved render state.
   * @param {object} mouth
   * @param {{ x: number, y: number }} gaze
   * @returns {string}
   */
  _buildMouthPath(mouth, gaze) {
    // Subtle 2.5D head-follow parallax with gaze
    const cx = gaze.x * 8;
    const cy = 80 + gaze.y * 5;

    const curvature = mouth.curvature ?? 0;
    const open = Math.max(0, mouth.open ?? 0);
    const asym = mouth.asym ?? 0;
    const roundness = clamp(mouth.roundness ?? 0.55, 0.1, 1);
    const catness = clamp(mouth.catness ?? 0, 0, 1);

    // Gently compact horizontal span when opening wide into an O shape,
    // plus subtle 3D perspective foreshortening on lateral gaze
    const mouthPerspective = 1 - Math.abs(gaze.x) * 0.05;
    const baseHalfW = (mouth.width ?? 35) * mouthPerspective;
    const w = baseHalfW * (1 - open * 0.1 * (1 - Math.abs(curvature)));

    const cornerOffsetY = -curvature * 9;
    const midBendY = curvature * 16.5;

    const leftCornerY = cy + cornerOffsetY + asym * 4.5;
    const rightCornerY = cy + cornerOffsetY - asym * 6.5;
    const asymX = asym * 5;

    const Lx = cx - w;
    const Rx = cx + w;

    // Cat `w` (`ω`) upper contour parameters
    const sign = curvature < -0.15 ? -1 : 1;
    const lobeDepth = sign * (13 + Math.abs(curvature) * 5);
    const peakOffsetY = -sign * (5.5 + Math.abs(curvature) * 1.5);

    const stdMidY = cy + midBendY;
    const catMidY = cy + peakOffsetY;
    const centerPeakY = lerp(stdMidY, catMidY, catness);

    const catCornerLift = lerp(0, -sign * 2.5, catness);
    const closedLy = leftCornerY + catCornerLift;
    const closedRy = rightCornerY + catCornerLift;

    // Shared `w` upper contour coordinates (used for both closed and open cat mouth)
    const midX = cx + asymX * 0.45;
    const lobeY = lerp(stdMidY, cy + lobeDepth, catness);

    const c1x = lerp(cx - w * 0.65, Lx + w * 0.18, catness);
    const c2x = lerp(cx - w * 0.25, midX - w * 0.24, catness);
    const c3x = lerp(cx + w * 0.25, midX + w * 0.24, catness);
    const c4x = lerp(cx + w * 0.65, Rx - w * 0.18, catness);

    const leftLobeY = lobeY + asym * 2.5;
    const rightLobeY = lobeY - asym * 3.5;

    // Closed line-art stroke when mouth opening is negligible
    if (open <= 0.015) {
      if (catness <= 0.02) {
        // Low roundness + negative curvature yields a crisp `^` caret symbol for sad
        const hx = w * lerp(0.14, 0.55, roundness);
        return `M ${Lx.toFixed(2)},${closedLy.toFixed(2)} C ${(cx - hx + asymX).toFixed(2)},${stdMidY.toFixed(2)} ${(cx + hx + asymX).toFixed(2)},${stdMidY.toFixed(2)} ${Rx.toFixed(2)},${closedRy.toFixed(2)}`;
      }

      return [
        `M ${Lx.toFixed(2)},${closedLy.toFixed(2)}`,
        `C ${c1x.toFixed(2)},${leftLobeY.toFixed(2)} ${c2x.toFixed(2)},${leftLobeY.toFixed(2)} ${midX.toFixed(2)},${centerPeakY.toFixed(2)}`,
        `C ${c3x.toFixed(2)},${rightLobeY.toFixed(2)} ${c4x.toFixed(2)},${rightLobeY.toFixed(2)} ${Rx.toFixed(2)},${closedRy.toFixed(2)}`,
      ].join(' ');
    }

    // Open cat mouth (`catness > 0.02`):
    // Preserve the exact `w` upper contour at low openings and attach a smooth lower jaw pouch
    // beneath the lobes so the lower lip NEVER crosses over the upper `w` at small `open` values.
    if (catness > 0.02) {
      const tOpen = clamp((open - 0.015) / 0.985, 0, 1);

      // Gentle upward relaxation of the `w` contour only at larger openings
      const upperLift = tOpen * 3.0;
      const uLy = closedLy - upperLift * 0.4;
      const uRy = closedRy - upperLift * 0.4;
      const uLeftLobeY = leftLobeY - upperLift;
      const uRightLobeY = rightLobeY - upperLift;
      const uPeakY = centerPeakY - upperLift * 0.6;

      // Attachment parameter moves smoothly from inner lobe crest (u=0.58) out to outer corners (u=0)
      const attachRatio = clamp(1 - tOpen / 0.48, 0, 1);
      const uLeft = attachRatio * 0.56;
      const uRight = 1 - uLeft;

      const axL = evalCubic(Lx, c1x, c2x, midX, uLeft);
      const ayL = evalCubic(uLy, uLeftLobeY, uLeftLobeY, uPeakY, uLeft);
      const axR = evalCubic(midX, c3x, c4x, Rx, uRight);
      const ayR = evalCubic(uPeakY, uRightLobeY, uRightLobeY, uRy, uRight);

      const maxAttachY = Math.max(ayL, ayR, uLeftLobeY, uRightLobeY);
      const jawDrop = 4 + tOpen * 27;
      const jawBottomY = maxAttachY + jawDrop - (uLeft > 0 ? 3.5 : 0);

      const jawSpan = axR - axL;
      const j1x = axL + jawSpan * 0.14;
      const j2x = axR - jawSpan * 0.14;
      const jCtrlY = jawBottomY + jawDrop * 0.18;

      const upperPath = [
        `M ${Lx.toFixed(2)},${uLy.toFixed(2)}`,
        `C ${c1x.toFixed(2)},${uLeftLobeY.toFixed(2)} ${c2x.toFixed(2)},${uLeftLobeY.toFixed(2)} ${midX.toFixed(2)},${uPeakY.toFixed(2)}`,
        `C ${c3x.toFixed(2)},${uRightLobeY.toFixed(2)} ${c4x.toFixed(2)},${uRightLobeY.toFixed(2)} ${Rx.toFixed(2)},${uRy.toFixed(2)}`,
      ];

      // When open wide enough that jaw attaches at outer corners, close into a single continuous loop
      if (uLeft <= 0.005) {
        return [
          ...upperPath,
          `C ${j2x.toFixed(2)},${jCtrlY.toFixed(2)} ${j1x.toFixed(2)},${jCtrlY.toFixed(2)} ${Lx.toFixed(2)},${uLy.toFixed(2)}`,
          'Z',
        ].join(' ');
      }

      // At low openings, draw the intact `w` contour plus a clean rounded jaw pouch tucked underneath
      return [
        ...upperPath,
        `M ${axL.toFixed(2)},${ayL.toFixed(2)}`,
        `C ${j1x.toFixed(2)},${jCtrlY.toFixed(2)} ${j2x.toFixed(2)},${jCtrlY.toFixed(2)} ${axR.toFixed(2)},${ayR.toFixed(2)}`,
      ].join(' ');
    }

    // Standard geometric cavity (e.g. surprised `O` or non-cat mouth shapes)
    const upperRise = open * (8 + roundness * 14) * (1 - Math.max(0, curvature) * 0.55);
    const lowerDrop = open * (24 + roundness * 8);

    const upperMidY = cy + midBendY * 0.35 - upperRise;
    const lowerMidY = cy + midBendY * 0.85 + lowerDrop;

    const avgCornerY = (closedLy + closedRy) * 0.5;
    const cornerPullY = avgCornerY + open * 3.5 * (1 - Math.abs(curvature));
    const Ly = lerp(closedLy, cornerPullY, Math.min(1, open * 1.4));
    const Ry = lerp(closedRy, cornerPullY, Math.min(1, open * 1.4));

    const kx = w * lerp(0.18, 0.62, roundness);
    const kyTop = upperRise * roundness * 0.65;
    const kyBot = lowerDrop * roundness * 0.65;
    const openMidX = cx + asymX * 0.5;

    return [
      `M ${Lx.toFixed(2)},${Ly.toFixed(2)}`,
      `C ${Lx.toFixed(2)},${(Ly - kyTop).toFixed(2)} ${(cx - kx + asymX).toFixed(2)},${upperMidY.toFixed(2)} ${openMidX.toFixed(2)},${upperMidY.toFixed(2)}`,
      `C ${(cx + kx + asymX).toFixed(2)},${upperMidY.toFixed(2)} ${Rx.toFixed(2)},${(Ry - kyTop).toFixed(2)} ${Rx.toFixed(2)},${Ry.toFixed(2)}`,
      `C ${Rx.toFixed(2)},${(Ry + kyBot).toFixed(2)} ${(cx + kx + asymX).toFixed(2)},${lowerMidY.toFixed(2)} ${openMidX.toFixed(2)},${lowerMidY.toFixed(2)}`,
      `C ${(cx - kx + asymX).toFixed(2)},${lowerMidY.toFixed(2)} ${Lx.toFixed(2)},${(Ly + kyBot).toFixed(2)} ${Lx.toFixed(2)},${Ly.toFixed(2)}`,
      'Z',
    ].join(' ');
  }

  /**
   * Update mouth SVG path from resolved render state.
   * @param {object} renderState
   */
  render(renderState) {
    const d = this._buildMouthPath(renderState.mouth, renderState.gaze);
    if (d !== this._lastD) {
      this._lastD = d;
      this.path.setAttribute('d', d);
    }
  }

  destroy() {
    this.group.remove();
  }
}
