import { clamp } from '../core/StateManager.js';

/**
 * Determine whether a message contains any non-English alphabetic/ideographic letters.
 * Pure ASCII text and punctuation/emoji-only decorations remain in monospace.
 * @param {string} message
 * @returns {boolean}
 */
function isNonEnglishText(message) {
  for (const ch of message) {
    const code = ch.codePointAt(0);
    if (code > 0x7f && /\p{L}/u.test(ch)) {
      return true;
    }
  }
  return false;
}

/**
 * Renders optional centered bottom neon HUD caption inside the face stage.
 * Uses monospace typography for English/ASCII and switches to Noto Sans for non-English scripts.
 */
export class TextRenderer {
  /**
   * @param {HTMLElement} stage
   * @param {import('./GlowRenderer.js').GlowRenderer} glowRenderer
   */
  constructor(stage, glowRenderer) {
    this.stage = stage;
    this.glowRenderer = glowRenderer;

    this.wrap = document.createElement('div');
    this.wrap.className = 'neon-face-text-wrap';
    this.wrap.hidden = true;

    this.sheen = document.createElement('div');
    this.sheen.className = 'neon-face-text-sheen';
    this.sheen.setAttribute('aria-hidden', 'true');

    this.body = document.createElement('div');
    this.body.className = 'neon-face-text-body';

    this.voice = document.createElement('span');
    this.voice.className = 'neon-face-text-voice';
    this.voice.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) {
      const bar = document.createElement('span');
      bar.className = 'neon-face-text-voice-bar';
      this.voice.appendChild(bar);
    }

    this.el = document.createElement('div');
    this.el.className = 'neon-face-text';
    this.el.setAttribute('aria-live', 'polite');
    this.el.hidden = true;

    this.progress = document.createElement('div');
    this.progress.className = 'neon-face-text-progress';
    this.progress.setAttribute('aria-hidden', 'true');

    this.progressFill = document.createElement('div');
    this.progressFill.className = 'neon-face-text-progress-fill';
    this.progress.appendChild(this.progressFill);

    this.body.append(this.voice, this.el);
    this.wrap.append(this.sheen, this.body, this.progress);
    this.stage.appendChild(this.wrap);

    this._lastKey = '';
    this._lastNonce = -1;
  }

  /**
   * Restart entrance, sheen, and progress animations for a newly dispatched message.
   */
  _restartEntranceAnimations() {
    this.wrap.classList.remove('is-animating');
    // Force reflow once per new message so CSS keyframes replay cleanly on replacement.
    void this.wrap.offsetWidth;
    this.wrap.classList.add('is-animating');
  }

  /**
   * Update rendered text element from resolved render state.
   * @param {object} renderState
   */
  render(renderState) {
    const text = renderState.text;
    const appearance = renderState.appearance;

    if (!text || !text.visible || !text.message) {
      if (this._lastKey !== 'hidden') {
        this._lastKey = 'hidden';
        this._lastNonce = -1;
        this.wrap.classList.remove('is-visible', 'is-animating', 'is-speaking');
        this.wrap.hidden = true;
        this.el.classList.remove('is-visible', 'is-non-english');
        this.el.hidden = true;
        this.el.textContent = '';
      }
      return;
    }

    const color = text.color || appearance.color || '#ffffff';
    const intensity = clamp(appearance.glowIntensity ?? 0.8, 0, 2);
    const speaking = Boolean(text.speaking);
    const duration = clamp(text.duration || 1000, 50, 60000);
    const nonce = text.nonce ?? 0;

    const key = `${text.message}|${color}|${intensity.toFixed(2)}|${speaking ? 1 : 0}|${duration}|${nonce}`;
    if (key === this._lastKey) return;
    this._lastKey = key;

    const parsed = this.glowRenderer.parseColor(color) ?? { r: 255, g: 255, b: 255 };
    const { r, g, b } = parsed;

    this.wrap.style.setProperty('--text-rgb', `${r}, ${g}, ${b}`);
    this.wrap.style.setProperty('--text-duration', `${duration}ms`);
    this.wrap.style.setProperty('--text-glow-alpha', intensity <= 0.005 ? '0' : clamp(0.24 * intensity, 0, 0.45).toFixed(3));
    this.wrap.style.setProperty('--text-border-alpha', intensity <= 0.005 ? '0.28' : clamp(0.36 + 0.14 * intensity, 0.28, 0.68).toFixed(3));

    this.el.style.color = `rgb(${r}, ${g}, ${b})`;
    if (intensity <= 0.005) {
      this.el.style.textShadow = 'none';
    } else {
      const a1 = clamp(0.8 * intensity, 0, 1).toFixed(3);
      const a2 = clamp(0.45 * intensity, 0, 1).toFixed(3);
      const a3 = clamp(0.2 * intensity, 0, 1).toFixed(3);
      this.el.style.textShadow = `0 0 6px rgba(${r}, ${g}, ${b}, ${a1}), 0 0 16px rgba(${r}, ${g}, ${b}, ${a2}), 0 0 28px rgba(${r}, ${g}, ${b}, ${a3})`;
    }

    const nonEnglish = isNonEnglishText(text.message);
    this.el.classList.toggle('is-non-english', nonEnglish);
    this.wrap.classList.toggle('is-speaking', speaking);

    this.el.textContent = text.message;
    this.el.hidden = false;
    this.wrap.hidden = false;
    this.el.classList.add('is-visible');
    this.wrap.classList.add('is-visible');

    if (nonce !== this._lastNonce) {
      this._lastNonce = nonce;
      this._restartEntranceAnimations();
    }
  }

  destroy() {
    this.wrap.remove();
    this.glowRenderer = null;
    this.stage = null;
  }
}
