import { clamp } from '../core/StateManager.js';

/**
 * Parses any valid CSS color string into RGB components using a cached
 * offscreen canvas context (with regex fallback for non-DOM environments).
 */
export class GlowRenderer {
  /**
   * @param {SVGElement} svgRoot
   */
  constructor(svgRoot) {
    this.svgRoot = svgRoot;
    this._lastCacheKey = '';
    this._probeCtx = null;

    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      this._probeCtx = canvas.getContext('2d');
    }
  }

  /**
   * Validate and resolve a CSS color string to { rgb: [r, g, b], normalized: string } or null.
   * @param {string} color
   * @returns {{ r: number, g: number, b: number, normalized: string } | null}
   */
  parseColor(color) {
    if (typeof color !== 'string') return null;
    const trimmed = color.trim();
    if (!trimmed) return null;

    // Validate with CSS.supports when available
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
      if (!CSS.supports('color', trimmed)) {
        return null;
      }
    }

    if (this._probeCtx) {
      // Probe with two distinct sentinel values so literal black / sentinel strings resolve accurately
      this._probeCtx.fillStyle = '#010203';
      this._probeCtx.fillStyle = trimmed;
      const first = this._probeCtx.fillStyle;

      this._probeCtx.fillStyle = '#040506';
      this._probeCtx.fillStyle = trimmed;
      const second = this._probeCtx.fillStyle;

      if (first !== second) {
        return null;
      }

      const rgb = this._extractRgb(first);
      if (!rgb) return null;
      return {
        ...rgb,
        normalized: first,
      };
    }

    // Fallback hex parser if running outside a full DOM canvas environment
    const hex = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
      let raw = hex[1];
      if (raw.length === 3) {
        raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
      }
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16),
        normalized: `#${raw.toLowerCase()}`,
      };
    }

    return null;
  }

  /**
   * @param {string} cssColor Normalized canvas fillStyle (#rrggbb or rgba(...))
   * @returns {{ r: number, g: number, b: number } | null}
   */
  _extractRgb(cssColor) {
    if (cssColor.startsWith('#') && cssColor.length === 7) {
      return {
        r: parseInt(cssColor.slice(1, 3), 16),
        g: parseInt(cssColor.slice(3, 5), 16),
        b: parseInt(cssColor.slice(5, 7), 16),
      };
    }
    const match = cssColor.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (match) {
      return {
        r: Number(match[1]),
        g: Number(match[2]),
        b: Number(match[3]),
      };
    }
    return null;
  }

  /**
   * Apply CSS variables for stroke color and layered drop-shadow neon glow.
   * @param {{ color: string, glowIntensity: number, glowRadius: number }} appearance
   */
  render(appearance) {
    if (!this.svgRoot) return;

    const intensity = clamp(appearance.glowIntensity, 0, 2);
    const radius = clamp(appearance.glowRadius, 0, 80);
    const key = `${appearance.color}|${intensity.toFixed(3)}|${radius.toFixed(2)}`;

    if (key === this._lastCacheKey) return;
    this._lastCacheKey = key;

    const parsed = this.parseColor(appearance.color) ?? { r: 255, g: 255, b: 255, normalized: '#ffffff' };
    const { r, g, b } = parsed;

    this.svgRoot.style.setProperty('--face-stroke-color', `rgb(${r}, ${g}, ${b})`);

    if (intensity <= 0.005 || radius <= 0.05) {
      this.svgRoot.style.setProperty('--face-glow-filter', 'none');
      this.svgRoot.style.setProperty('--face-tongue-glow-filter', 'none');
      return;
    }

    const r1 = (radius * 0.22).toFixed(2);
    const r2 = (radius * 0.68).toFixed(2);
    const r3 = (radius * 1.55).toFixed(2);

    const a1 = clamp(0.88 * intensity, 0, 1).toFixed(3);
    const a2 = clamp(0.54 * intensity, 0, 1).toFixed(3);
    const a3 = clamp(0.28 * intensity, 0, 1).toFixed(3);

    const layers = [
      `drop-shadow(0 0 ${r1}px rgba(${r}, ${g}, ${b}, ${a1}))`,
      `drop-shadow(0 0 ${r2}px rgba(${r}, ${g}, ${b}, ${a2}))`,
      `drop-shadow(0 0 ${r3}px rgba(${r}, ${g}, ${b}, ${a3}))`,
    ];

    if (intensity > 1.05) {
      const boostAlpha = clamp((intensity - 1.0) * 0.45, 0, 0.55).toFixed(3);
      const rBoost = (radius * 2.15).toFixed(2);
      layers.push(`drop-shadow(0 0 ${rBoost}px rgba(${r}, ${g}, ${b}, ${boostAlpha}))`);
    }

    this.svgRoot.style.setProperty('--face-glow-filter', layers.join(' '));

    const tr1 = (radius * 0.18).toFixed(2);
    const tr2 = (radius * 0.55).toFixed(2);
    const ta1 = clamp(0.85 * intensity, 0, 1).toFixed(3);
    const ta2 = clamp(0.45 * intensity, 0, 1).toFixed(3);
    this.svgRoot.style.setProperty(
      '--face-tongue-glow-filter',
      `drop-shadow(0 0 ${tr1}px rgba(255, 112, 166, ${ta1})) drop-shadow(0 0 ${tr2}px rgba(255, 112, 166, ${ta2}))`
    );
  }

  destroy() {
    this._probeCtx = null;
    this.svgRoot = null;
  }
}
