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

function splitCubic(p0, p1, p2, p3, t) {
  const a = lerp(p0, p1, t);
  const b = lerp(p1, p2, t);
  const c = lerp(p2, p3, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const f = lerp(d, e, t);
  return {
    left: [p0, a, d, f],
    right: [f, e, c, p3],
  };
}

function sliceCubic(p0, p1, p2, p3, t0, t1) {
  if (t0 <= 0 && t1 >= 1) return [p0, p1, p2, p3];
  const { right } = splitCubic(p0, p1, p2, p3, t0);
  if (t1 >= 1) return right;
  const localT = t0 >= 1 ? 0 : (t1 - t0) / (1 - t0);
  const { left } = splitCubic(right[0], right[1], right[2], right[3], localT);
  return left;
}

function reverseCubic([q0, q1, q2, q3]) {
  return [q3, q2, q1, q0];
}

function formatCubic(cx, cy) {
  return `C ${cx[1].toFixed(2)},${cy[1].toFixed(2)} ${cx[2].toFixed(2)},${cy[2].toFixed(2)} ${cx[3].toFixed(2)},${cy[3].toFixed(2)}`;
}

/**
 * Renders the expressive geometric neon mouth and tongue as continuous parametric SVG paths,
 * smoothly blending between closed `w` (`ω`) curves, `w` blep tongue, cat-like open meow shapes,
 * internal tongue domes, and standard geometric cavities.
 */
export class MouthRenderer {
  /**
   * @param {SVGGElement} parentGroup
   */
  constructor(parentGroup) {
    this.group = document.createElementNS(SVG_NS, 'g');
    this.group.setAttribute('class', 'neon-face-mouth-group');

    this.tongueFillPath = document.createElementNS(SVG_NS, 'path');
    this.tongueFillPath.setAttribute('class', 'neon-face-tongue-fill');

    this.tonguePath = document.createElementNS(SVG_NS, 'path');
    this.tonguePath.setAttribute('class', 'neon-face-element neon-face-tongue');

    this.tongueLinePath = document.createElementNS(SVG_NS, 'path');
    this.tongueLinePath.setAttribute('class', 'neon-face-element neon-face-tongue-line');

    this.path = document.createElementNS(SVG_NS, 'path');
    this.path.setAttribute('class', 'neon-face-element neon-face-mouth');

    this.group.appendChild(this.tongueFillPath);
    this.group.appendChild(this.tonguePath);
    this.group.appendChild(this.tongueLinePath);
    this.group.appendChild(this.path);
    parentGroup.appendChild(this.group);

    this._lastD = '';
    this._lastTongueD = '';
    this._lastTongueFillD = '';
    this._lastTongueLineD = '';
  }

  /**
   * Build SVG path strings for the mouth and tongue from resolved render state.
   * @param {object} mouth
   * @param {{ x: number, y: number }} gaze
   * @returns {{ mouthD: string, tongueD: string, tongueFillD: string, tongueLineD: string }}
   */
  _buildMouthAndTongue(mouth, gaze) {
    // Subtle 2.5D head-follow parallax with gaze
    const cx = gaze.x * 8;
    const cy = 80 + gaze.y * 5;

    const curvature = mouth.curvature ?? 0;
    const open = Math.max(0, mouth.open ?? 0);
    const asym = mouth.asym ?? 0;
    const roundness = clamp(mouth.roundness ?? 0.55, 0.1, 1);
    const catness = clamp(mouth.catness ?? 0, 0, 1);
    const tongue = clamp(mouth.tongue ?? 0, 0, 1);

    // Gently compact horizontal span when opening (cats narrow their muzzle when meowing),
    // plus subtle 3D perspective foreshortening on lateral gaze
    const mouthPerspective = 1 - Math.abs(gaze.x) * 0.05;
    const baseHalfW = (mouth.width ?? 35) * mouthPerspective;
    const catNarrow = catness * open * 0.22;
    const stdNarrow = (1 - catness) * open * 0.1 * (1 - Math.abs(curvature));
    const w = baseHalfW * (1 - catNarrow - stdNarrow);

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

    const midX = cx + asymX * 0.45;
    const lobeY = lerp(stdMidY, cy + lobeDepth, catness);

    const c1x = lerp(cx - w * 0.65, Lx + w * 0.18, catness);
    const c2x = lerp(cx - w * 0.25, midX - w * 0.24, catness);
    const c3x = lerp(cx + w * 0.25, midX + w * 0.24, catness);
    const c4x = lerp(cx + w * 0.65, Rx - w * 0.18, catness);

    const leftLobeY = lobeY + asym * 2.5;
    const rightLobeY = lobeY - asym * 3.5;

    // -------------------------------------------------------------------------
    // 1. Closed mouth (with optional blep tongue sticking out under `w`)
    // -------------------------------------------------------------------------
    if (open <= 0.015) {
      let mouthD = '';
      let tongueD = '';
      let tongueFillD = '';
      let tongueLineD = '';

      if (catness <= 0.02) {
        const hx = w * lerp(0.14, 0.55, roundness);
        const cxArr = [Lx, cx - hx + asymX, cx + hx + asymX, Rx];
        const cyArr = [closedLy, stdMidY, stdMidY, closedRy];
        mouthD = `M ${Lx.toFixed(2)},${closedLy.toFixed(2)} ${formatCubic(cxArr, cyArr)}`;

        if (tongue > 0.02) {
          const tTongue = clamp((tongue - 0.02) / 0.98, 0, 1);
          const uHalf = lerp(0.14, 0.21, tTongue);
          const uL = 0.5 - uHalf;
          const uR = 0.5 + uHalf;

          const axL = evalCubic(cxArr[0], cxArr[1], cxArr[2], cxArr[3], uL);
          const ayL = evalCubic(cyArr[0], cyArr[1], cyArr[2], cyArr[3], uL);
          const axR = evalCubic(cxArr[0], cxArr[1], cxArr[2], cxArr[3], uR);
          const ayR = evalCubic(cyArr[0], cyArr[1], cyArr[2], cyArr[3], uR);

          const tongueMidX = (axL + axR) * 0.5;
          const tongueDrop = lerp(2.5, 19.5, tTongue);
          const tipY = Math.max(ayL, ayR) + tongueDrop;
          const span = axR - axL;

          const leftUX = [axL, axL - span * 0.03, tongueMidX - span * 0.28, tongueMidX];
          const leftUY = [ayL, ayL + tongueDrop * 0.62, tipY, tipY];
          const rightUX = [tongueMidX, tongueMidX + span * 0.28, axR + span * 0.03, axR];
          const rightUY = [tipY, tipY, ayR + tongueDrop * 0.62, ayR];

          const topRetX = reverseCubic(sliceCubic(cxArr[0], cxArr[1], cxArr[2], cxArr[3], uL, uR));
          const topRetY = reverseCubic(sliceCubic(cyArr[0], cyArr[1], cyArr[2], cyArr[3], uL, uR));

          tongueD = `M ${axL.toFixed(2)},${ayL.toFixed(2)} ${formatCubic(leftUX, leftUY)} ${formatCubic(rightUX, rightUY)}`;
          tongueFillD = `${tongueD} ${formatCubic(topRetX, topRetY)} Z`;

          if (tongueDrop >= 5.0) {
            const creaseTopY = (ayL + ayR) * 0.5 + 3.5;
            const creaseBotY = tipY - 4.5;
            if (creaseBotY > creaseTopY + 1.5) {
              tongueLineD = `M ${tongueMidX.toFixed(2)},${creaseTopY.toFixed(2)} L ${tongueMidX.toFixed(2)},${creaseBotY.toFixed(2)}`;
            }
          }
        }
        return { mouthD, tongueD, tongueFillD, tongueLineD };
      }

      const wLeftX = [Lx, c1x, c2x, midX];
      const wLeftY = [closedLy, leftLobeY, leftLobeY, centerPeakY];
      const wRightX = [midX, c3x, c4x, Rx];
      const wRightY = [centerPeakY, rightLobeY, rightLobeY, closedRy];

      mouthD = [
        `M ${Lx.toFixed(2)},${closedLy.toFixed(2)}`,
        formatCubic(wLeftX, wLeftY),
        formatCubic(wRightX, wRightY),
      ].join(' ');

      if (tongue > 0.02) {
        const tTongue = clamp((tongue - 0.02) / 0.98, 0, 1);
        const uAttach = lerp(0.74, 0.64, Math.min(1, tTongue * 1.2));

        const axL = evalCubic(wLeftX[0], wLeftX[1], wLeftX[2], wLeftX[3], uAttach);
        const ayL = evalCubic(wLeftY[0], wLeftY[1], wLeftY[2], wLeftY[3], uAttach);
        const axR = evalCubic(wRightX[0], wRightX[1], wRightX[2], wRightX[3], 1 - uAttach);
        const ayR = evalCubic(wRightY[0], wRightY[1], wRightY[2], wRightY[3], 1 - uAttach);

        const tongueMidX = midX + asym * 1.5;
        const tongueDrop = lerp(2.5, 19.5, tTongue);
        const tipY = Math.max(ayL, ayR) + tongueDrop;
        const span = Math.max(8, axR - axL);

        const leftUX = [axL, axL - span * 0.03, tongueMidX - span * 0.28, tongueMidX];
        const leftUY = [ayL, ayL + tongueDrop * 0.62, tipY, tipY];
        const rightUX = [tongueMidX, tongueMidX + span * 0.28, axR + span * 0.03, axR];
        const rightUY = [tipY, tipY, ayR + tongueDrop * 0.62, ayR];

        const retRightX = reverseCubic(sliceCubic(wRightX[0], wRightX[1], wRightX[2], wRightX[3], 0, 1 - uAttach));
        const retRightY = reverseCubic(sliceCubic(wRightY[0], wRightY[1], wRightY[2], wRightY[3], 0, 1 - uAttach));
        const retLeftX = reverseCubic(sliceCubic(wLeftX[0], wLeftX[1], wLeftX[2], wLeftX[3], uAttach, 1));
        const retLeftY = reverseCubic(sliceCubic(wLeftY[0], wLeftY[1], wLeftY[2], wLeftY[3], uAttach, 1));

        tongueD = `M ${axL.toFixed(2)},${ayL.toFixed(2)} ${formatCubic(leftUX, leftUY)} ${formatCubic(rightUX, rightUY)}`;
        tongueFillD = `${tongueD} ${formatCubic(retRightX, retRightY)} ${formatCubic(retLeftX, retLeftY)} Z`;

        if (tongueDrop >= 5.0) {
          const creaseTopY = centerPeakY + 4.8;
          const creaseBotY = tipY - 4.8;
          if (creaseBotY > creaseTopY + 1.5) {
            tongueLineD = `M ${tongueMidX.toFixed(2)},${creaseTopY.toFixed(2)} L ${tongueMidX.toFixed(2)},${creaseBotY.toFixed(2)}`;
          }
        }
      }

      return { mouthD, tongueD, tongueFillD, tongueLineD };
    }

    // -------------------------------------------------------------------------
    // 2. Open mouth (cat meow rounded-triangle jaw OR standard cavity)
    // -------------------------------------------------------------------------
    const tOpen = clamp((open - 0.015) / 0.985, 0, 1);

    let mouthD = '';
    let jawMidX = cx + asymX * 0.5;
    let jawBottomY = cy;
    let cavityTopY = cy;
    let jawRightX;
    let jawRightY;
    let jawLeftX;
    let jawLeftY;

    if (catness > 0.02) {
      // Softly drop outer corners slightly as mouth opens while lifting the inner lobes
      // to keep a rounded cat `w` upper lip without sharp crescent-horn corners.
      const uLy = closedLy + tOpen * 3.8;
      const uRy = closedRy + tOpen * 3.8;
      const uPeakY = centerPeakY - tOpen * 2.2;

      const targetOpenLobeY = sign > 0 ? cy - 1.5 : cy - 5.5;
      const lobeRelax = clamp(tOpen / 0.45, 0, 0.92);
      const uLeftLobeY = lerp(leftLobeY, targetOpenLobeY + asym * 1.8, lobeRelax);
      const uRightLobeY = lerp(rightLobeY, targetOpenLobeY - asym * 1.8, lobeRelax);

      // Attachment slides smoothly from inner lobe slopes (u=0.52) to outer corners (u=0)
      const attachRatio = clamp(1 - tOpen / 0.34, 0, 1);
      const uLeft = attachRatio * 0.52;
      const uRight = 1 - uLeft;

      const axL = evalCubic(Lx, c1x, c2x, midX, uLeft);
      const ayL = evalCubic(uLy, uLeftLobeY, uLeftLobeY, uPeakY, uLeft);
      const axR = evalCubic(midX, c3x, c4x, Rx, uRight);
      const ayR = evalCubic(uPeakY, uRightLobeY, uRightLobeY, uRy, uRight);

      const lobeMidYL = evalCubic(uLy, uLeftLobeY, uLeftLobeY, uPeakY, 0.48);
      const lobeMidYR = evalCubic(uPeakY, uRightLobeY, uRightLobeY, uRy, 0.52);
      const safeTopY = Math.max(ayL, ayR, lobeMidYL, lobeMidYR);

      const minClearance = lerp(1.5, 6.5, clamp(tOpen / 0.18, 0, 1));
      const jawDrop = 3.5 + tOpen * 23.0;
      jawBottomY =
        uLeft > 0
          ? Math.max(safeTopY + minClearance, Math.max(ayL, ayR) + jawDrop - 1.5)
          : Math.max(safeTopY + 5.0, Math.max(ayL, ayR) + jawDrop);

      jawMidX = (axL + axR) * 0.5 + asymX * 0.15;
      const jawSpan = axR - axL;

      // Tapered rounded-cat-chin lower jaw (narrower toward bottom chin, guaranteed below upper lobes)
      const sideDropCtrlY_R = Math.max(ayR + jawDrop * 0.65, lobeMidYR + minClearance * 0.7);
      const sideDropCtrlY_L = Math.max(ayL + jawDrop * 0.65, lobeMidYL + minClearance * 0.7);

      jawRightX = [axR, axR - jawSpan * 0.04, jawMidX + jawSpan * 0.22, jawMidX];
      jawRightY = [ayR, sideDropCtrlY_R, jawBottomY, jawBottomY];
      jawLeftX = [jawMidX, jawMidX - jawSpan * 0.22, axL + jawSpan * 0.04, axL];
      jawLeftY = [jawBottomY, jawBottomY, sideDropCtrlY_L, ayL];

      cavityTopY = Math.max(uPeakY, (lobeMidYL + lobeMidYR) * 0.5);

      const upperPath = [
        `M ${Lx.toFixed(2)},${uLy.toFixed(2)}`,
        `C ${c1x.toFixed(2)},${uLeftLobeY.toFixed(2)} ${c2x.toFixed(2)},${uLeftLobeY.toFixed(2)} ${midX.toFixed(2)},${uPeakY.toFixed(2)}`,
        `C ${c3x.toFixed(2)},${uRightLobeY.toFixed(2)} ${c4x.toFixed(2)},${uRightLobeY.toFixed(2)} ${Rx.toFixed(2)},${uRy.toFixed(2)}`,
      ];

      if (uLeft <= 0.005) {
        mouthD = [
          ...upperPath,
          formatCubic(jawRightX, jawRightY),
          formatCubic(jawLeftX, jawLeftY),
          'Z',
        ].join(' ');
      } else {
        mouthD = [
          ...upperPath,
          `M ${axR.toFixed(2)},${ayR.toFixed(2)}`,
          formatCubic(jawRightX, jawRightY),
          formatCubic(jawLeftX, jawLeftY),
        ].join(' ');
      }
    } else {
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

      jawMidX = openMidX;
      jawBottomY = lowerMidY;
      cavityTopY = upperMidY;

      jawRightX = [Rx, Rx, cx + kx + asymX, openMidX];
      jawRightY = [Ry, Ry + kyBot, lowerMidY, lowerMidY];
      jawLeftX = [openMidX, cx - kx + asymX, Lx, Lx];
      jawLeftY = [lowerMidY, lowerMidY, Ly + kyBot, Ly];

      mouthD = [
        `M ${Lx.toFixed(2)},${Ly.toFixed(2)}`,
        `C ${Lx.toFixed(2)},${(Ly - kyTop).toFixed(2)} ${(cx - kx + asymX).toFixed(2)},${upperMidY.toFixed(2)} ${openMidX.toFixed(2)},${upperMidY.toFixed(2)}`,
        `C ${(cx + kx + asymX).toFixed(2)},${upperMidY.toFixed(2)} ${Rx.toFixed(2)},${(Ry - kyTop).toFixed(2)} ${Rx.toFixed(2)},${Ry.toFixed(2)}`,
        formatCubic(jawRightX, jawRightY),
        formatCubic(jawLeftX, jawLeftY),
        'Z',
      ].join(' ');
    }

    // -------------------------------------------------------------------------
    // 3. Tongue inside open mouth (or protruding over lower jaw if tongue > 0)
    // -------------------------------------------------------------------------
    let tongueD = '';
    let tongueFillD = '';
    let tongueLineD = '';

    if (tongue > 0.02) {
      const tTongue = clamp((tongue - 0.02) / 0.98, 0, 1);
      const tJaw = lerp(0.55, 0.36, tTongue);

      const txR = evalCubic(jawRightX[0], jawRightX[1], jawRightX[2], jawRightX[3], tJaw);
      const tyR = evalCubic(jawRightY[0], jawRightY[1], jawRightY[2], jawRightY[3], tJaw);
      const txL = evalCubic(jawLeftX[0], jawLeftX[1], jawLeftX[2], jawLeftX[3], 1 - tJaw);
      const tyL = evalCubic(jawLeftY[0], jawLeftY[1], jawLeftY[2], jawLeftY[3], 1 - tJaw);

      const span = Math.max(10, txR - txL);
      const blepDrop = lerp(2.0, 16.5, tTongue);
      const tipY = jawBottomY + blepDrop;
      const tongueMidX = jawMidX;

      const leftUX = [txL, txL - span * 0.03, tongueMidX - span * 0.28, tongueMidX];
      const leftUY = [tyL, tyL + (tipY - tyL) * 0.62, tipY, tipY];
      const rightUX = [tongueMidX, tongueMidX + span * 0.28, txR + span * 0.03, txR];
      const rightUY = [tipY, tipY, tyR + (tipY - tyR) * 0.62, tyR];

      const jawSegRightX = sliceCubic(jawRightX[0], jawRightX[1], jawRightX[2], jawRightX[3], tJaw, 1);
      const jawSegRightY = sliceCubic(jawRightY[0], jawRightY[1], jawRightY[2], jawRightY[3], tJaw, 1);
      const jawSegLeftX = sliceCubic(jawLeftX[0], jawLeftX[1], jawLeftX[2], jawLeftX[3], 0, 1 - tJaw);
      const jawSegLeftY = sliceCubic(jawLeftY[0], jawLeftY[1], jawLeftY[2], jawLeftY[3], 0, 1 - tJaw);

      tongueD = `M ${txL.toFixed(2)},${tyL.toFixed(2)} ${formatCubic(leftUX, leftUY)} ${formatCubic(rightUX, rightUY)}`;
      tongueFillD = `${tongueD} ${formatCubic(jawSegRightX, jawSegRightY)} ${formatCubic(jawSegLeftX, jawSegLeftY)} Z`;

      if (blepDrop >= 4.5) {
        const creaseTopY = Math.max(cavityTopY + 3.0, (tyL + tyR) * 0.5 - 3.0);
        const creaseBotY = tipY - 4.5;
        if (creaseBotY > creaseTopY + 1.5) {
          tongueLineD = `M ${tongueMidX.toFixed(2)},${creaseTopY.toFixed(2)} L ${tongueMidX.toFixed(2)},${creaseBotY.toFixed(2)}`;
        }
      }
    } else {
      const innerShow = clamp((open - 0.14) / 0.28, 0, 1);
      if (innerShow > 0.01) {
        const tJaw = lerp(0.76, 0.56, innerShow);
        const txR = evalCubic(jawRightX[0], jawRightX[1], jawRightX[2], jawRightX[3], tJaw);
        const tyR = evalCubic(jawRightY[0], jawRightY[1], jawRightY[2], jawRightY[3], tJaw);
        const txL = evalCubic(jawLeftX[0], jawLeftX[1], jawLeftX[2], jawLeftX[3], 1 - tJaw);
        const tyL = evalCubic(jawLeftY[0], jawLeftY[1], jawLeftY[2], jawLeftY[3], 1 - tJaw);

        const availH = Math.max(0, jawBottomY - cavityTopY);
        const archLift = Math.min(availH * 0.42, (2.5 + tOpen * 8.5) * innerShow);

        if (archLift > 0.4) {
          const baseMidY = (tyL + tyR) * 0.5;
          const archCtrlY = baseMidY - archLift * 1.7;

          const jawSegRightX = sliceCubic(jawRightX[0], jawRightX[1], jawRightX[2], jawRightX[3], tJaw, 1);
          const jawSegRightY = sliceCubic(jawRightY[0], jawRightY[1], jawRightY[2], jawRightY[3], tJaw, 1);
          const jawSegLeftX = sliceCubic(jawLeftX[0], jawLeftX[1], jawLeftX[2], jawLeftX[3], 0, 1 - tJaw);
          const jawSegLeftY = sliceCubic(jawLeftY[0], jawLeftY[1], jawLeftY[2], jawLeftY[3], 0, 1 - tJaw);

          tongueD = `M ${txL.toFixed(2)},${tyL.toFixed(2)} Q ${jawMidX.toFixed(2)},${archCtrlY.toFixed(2)} ${txR.toFixed(2)},${tyR.toFixed(2)}`;
          tongueFillD = `${tongueD} ${formatCubic(jawSegRightX, jawSegRightY)} ${formatCubic(jawSegLeftX, jawSegLeftY)} Z`;
        }
      }
    }

    return { mouthD, tongueD, tongueFillD, tongueLineD };
  }

  /**
   * Update mouth and tongue SVG paths from resolved render state.
   * @param {object} renderState
   */
  render(renderState) {
    const { mouthD, tongueD, tongueFillD, tongueLineD } = this._buildMouthAndTongue(
      renderState.mouth,
      renderState.gaze
    );

    if (mouthD !== this._lastD) {
      this._lastD = mouthD;
      this.path.setAttribute('d', mouthD);
    }
    if (tongueFillD !== this._lastTongueFillD) {
      this._lastTongueFillD = tongueFillD;
      this.tongueFillPath.setAttribute('d', tongueFillD);
    }
    if (tongueD !== this._lastTongueD) {
      this._lastTongueD = tongueD;
      this.tonguePath.setAttribute('d', tongueD);
    }
    if (tongueLineD !== this._lastTongueLineD) {
      this._lastTongueLineD = tongueLineD;
      this.tongueLinePath.setAttribute('d', tongueLineD);
    }
  }

  destroy() {
    this.group.remove();
  }
}
