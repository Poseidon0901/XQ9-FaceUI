import { EyeRenderer } from './EyeRenderer.js';
import { MouthRenderer } from './MouthRenderer.js';
import { EarRenderer } from './EarRenderer.js';
import { WhiskerRenderer } from './WhiskerRenderer.js';
import { GlowRenderer } from './GlowRenderer.js';
import { TextRenderer } from './TextRenderer.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Top-level SVG rendering coordinator.
 * Purely displays the current resolved facial state without owning animation
 * timing, control logic, or external API concerns.
 */
export class FaceRenderer {
  /**
   * @param {HTMLElement} container
   */
  constructor(container) {
    if (!container || !(container instanceof HTMLElement)) {
      throw new TypeError('[NeonFace:FaceRenderer] A valid HTMLElement container is required.');
    }

    this.container = container;
    this._lastScale = null;

    this.stage = document.createElement('div');
    this.stage.className = 'neon-face-stage';

    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'neon-face-svg');
    this.svg.setAttribute('viewBox', '-220 -170 440 340');
    this.svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    this.svg.setAttribute('role', 'img');
    this.svg.setAttribute('aria-label', 'Neon Cat Face');

    this.glowLayer = document.createElementNS(SVG_NS, 'g');
    this.glowLayer.setAttribute('class', 'neon-face-glow-layer');

    this.scaleRoot = document.createElementNS(SVG_NS, 'g');
    this.scaleRoot.setAttribute('class', 'neon-face-root');

    this.glowLayer.appendChild(this.scaleRoot);
    this.svg.appendChild(this.glowLayer);
    this.stage.appendChild(this.svg);
    this.container.appendChild(this.stage);

    this.earRenderer = new EarRenderer(this.scaleRoot);
    this.whiskerRenderer = new WhiskerRenderer(this.scaleRoot);
    this.eyeRenderer = new EyeRenderer(this.scaleRoot);
    this.mouthRenderer = new MouthRenderer(this.scaleRoot);
    this.glowRenderer = new GlowRenderer(this.svg);
    this.textRenderer = new TextRenderer(this.stage, this.glowRenderer);
  }

  /**
   * Check whether a CSS color value is valid according to the glow renderer.
   * @param {string} color
   * @returns {boolean}
   */
  isValidColor(color) {
    return this.glowRenderer.parseColor(color) !== null;
  }

  /**
   * Render a complete resolved render state snapshot.
   * @param {object} renderState
   */
  render(renderState) {
    const scale = renderState.appearance.scale;
    const scaleKey = scale.toFixed(4);
    if (scaleKey !== this._lastScale) {
      this._lastScale = scaleKey;
      this.scaleRoot.setAttribute('transform', `scale(${scaleKey})`);
    }

    this.earRenderer.render(renderState);
    this.whiskerRenderer.render(renderState);
    this.eyeRenderer.render(renderState);
    this.mouthRenderer.render(renderState);
    this.glowRenderer.render(renderState.appearance);
    this.textRenderer.render(renderState);
  }

  /**
   * Cleanly remove DOM nodes and release references.
   */
  destroy() {
    this.earRenderer.destroy();
    this.whiskerRenderer.destroy();
    this.eyeRenderer.destroy();
    this.mouthRenderer.destroy();
    this.textRenderer.destroy();
    this.glowRenderer.destroy();
    this.stage.remove();
    this.container = null;
  }
}
