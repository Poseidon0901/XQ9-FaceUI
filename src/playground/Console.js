const SAMPLE_COMMANDS = [
  'face.blink()',
  'face.lookAt(0.5, -0.3)',
  'face.expression("curious")',
  'face.talk(0.7)',
  'face.stopTalking()',
  'face.getState()',
];

/**
 * Built-in JavaScript console for invoking the public `face` API directly
 * and observing live engine events and return values.
 */
export class Console {
  /**
   * @param {HTMLElement} container
   * @param {import('../core/Face.js').Face} face
   */
  constructor(container, face) {
    this.container = container;
    this.face = face;
    this._history = [];
    this._historyIndex = -1;
    this._logEvents = false;
    this._unsubscribers = [];

    this._buildUI();
    this._bindEvents();
    this._appendEntry('info', 'Ready. Execute any public `face` API call below.');
  }

  _buildUI() {
    this.root = document.createElement('section');
    this.root.className = 'pg-section pg-console-section';

    const header = document.createElement('div');
    header.className = 'pg-console-header';

    const title = document.createElement('h2');
    title.className = 'pg-section-title';
    title.textContent = 'JS Console';

    const actions = document.createElement('div');
    actions.className = 'pg-console-actions';

    const eventsLabel = document.createElement('label');
    eventsLabel.className = 'pg-mini-toggle';
    this._eventsToggle = document.createElement('input');
    this._eventsToggle.type = 'checkbox';
    this._eventsToggle.addEventListener('change', (e) => {
      this._logEvents = e.target.checked;
    });
    const eventsText = document.createElement('span');
    eventsText.textContent = 'Events';
    eventsLabel.append(this._eventsToggle, eventsText);

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'pg-btn pg-btn-subtle';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => {
      this._output.textContent = '';
    });

    actions.append(eventsLabel, clearBtn);
    header.append(title, actions);
    this.root.appendChild(header);

    const samples = document.createElement('div');
    samples.className = 'pg-sample-chips';
    for (const cmd of SAMPLE_COMMANDS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pg-sample-chip';
      chip.textContent = cmd;
      chip.addEventListener('click', () => {
        this._input.value = cmd;
        this.execute(cmd);
      });
      samples.appendChild(chip);
    }
    this.root.appendChild(samples);

    this._output = document.createElement('div');
    this._output.className = 'pg-console-output';
    this._output.setAttribute('aria-live', 'polite');
    this.root.appendChild(this._output);

    const form = document.createElement('form');
    form.className = 'pg-console-form';

    const promptPrefix = document.createElement('span');
    promptPrefix.className = 'pg-console-prompt';
    promptPrefix.textContent = '>';

    this._input = document.createElement('input');
    this._input.type = 'text';
    this._input.className = 'pg-console-input';
    this._input.placeholder = 'face.expression("happy")';
    this._input.autocomplete = 'off';
    this._input.spellcheck = false;
    this._input.setAttribute('aria-label', 'JavaScript API console input');

    const runBtn = document.createElement('button');
    runBtn.type = 'submit';
    runBtn.className = 'pg-btn pg-btn-accent';
    runBtn.textContent = 'Run';

    form.append(promptPrefix, this._input, runBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = this._input.value.trim();
      if (!code) return;
      this.execute(code);
      this._input.value = '';
    });

    this._input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        if (this._history.length === 0) return;
        e.preventDefault();
        this._historyIndex =
          this._historyIndex <= 0 ? this._history.length - 1 : this._historyIndex - 1;
        this._input.value = this._history[this._historyIndex];
      } else if (e.key === 'ArrowDown') {
        if (this._history.length === 0 || this._historyIndex === -1) return;
        e.preventDefault();
        if (this._historyIndex >= this._history.length - 1) {
          this._historyIndex = -1;
          this._input.value = '';
        } else {
          this._historyIndex += 1;
          this._input.value = this._history[this._historyIndex];
        }
      }
    });

    this.root.appendChild(form);
    this.container.appendChild(this.root);
  }

  _bindEvents() {
    const onWarning = (w) => {
      this._appendEntry('warn', `[warning] ${w.method}: ${w.message}`);
    };
    this.face.on('warning', onWarning);
    this._unsubscribers.push(() => this.face.off('warning', onWarning));

    const trackedEvents = [
      'blink',
      'expressionChange',
      'animationStart',
      'animationComplete',
      'stateChange',
      'talkStart',
      'talkStop',
      'sleep',
      'wake',
    ];

    for (const evt of trackedEvents) {
      const handler = (payload) => {
        if (!this._logEvents) return;
        let summary = '';
        if (evt === 'blink') summary = `eye=${payload?.eye}, auto=${payload?.autonomous}`;
        else if (evt === 'expressionChange') summary = `${payload?.previous} -> ${payload?.expression}`;
        else if (evt === 'stateChange') summary = `keys=[${(payload?.changedKeys || []).join(', ')}]`;
        else if (evt === 'animationStart') summary = `${payload?.type}${payload?.channel ? `:${payload.channel}` : ''}`;
        else if (evt === 'animationComplete') summary = `${payload?.type}${payload?.channel ? `:${payload.channel}` : ''} interrupted=${Boolean(payload?.interrupted)}`;
        else summary = this._formatValue(payload);
        this._appendEntry('event', `[event:${evt}] ${summary}`);
      };
      this.face.on(evt, handler);
      this._unsubscribers.push(() => this.face.off(evt, handler));
    }
  }

  /**
   * Execute a JavaScript expression or statement against the public `face` object.
   * @param {string} code
   */
  execute(code) {
    const trimmed = String(code ?? '').trim();
    if (!trimmed) return;

    if (this._history[this._history.length - 1] !== trimmed) {
      this._history.push(trimmed);
    }
    this._historyIndex = -1;

    this._appendEntry('cmd', `> ${trimmed}`);

    try {
      let fn;
      try {
        fn = new Function('face', `"use strict"; return (${trimmed});`);
      } catch {
        fn = new Function('face', `"use strict"; ${trimmed}`);
      }

      const result = fn(this.face);

      if (result && typeof result.then === 'function') {
        const pendingEl = this._appendEntry('result', '← Promise <pending>');
        result.then(
          (resolved) => {
            if (pendingEl && pendingEl.isConnected) {
              pendingEl.textContent = `← ${this._formatValue(resolved)}`;
            }
          },
          (err) => {
            if (pendingEl && pendingEl.isConnected) {
              pendingEl.className = 'pg-log-line is-error';
              pendingEl.textContent = `✖ ${err?.message || String(err)}`;
            }
          }
        );
      } else {
        this._appendEntry('result', `← ${this._formatValue(result)}`);
      }
    } catch (err) {
      this._appendEntry('error', `✖ ${err?.message || String(err)}`);
    }
  }

  _formatValue(value) {
    if (value === this.face) return '[Face API]';
    if (value === undefined) return 'undefined';
    if (typeof value === 'string') return JSON.stringify(value);
    if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      return String(value);
    }
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  _appendEntry(kind, text) {
    const line = document.createElement('div');
    line.className = `pg-log-line is-${kind}`;
    line.textContent = text;
    this._output.appendChild(line);

    // Keep output bounded to prevent unbounded DOM growth
    while (this._output.childElementCount > 120) {
      this._output.firstElementChild.remove();
    }
    this._output.scrollTop = this._output.scrollHeight;
    return line;
  }

  destroy() {
    for (const unsub of this._unsubscribers) unsub();
    this._unsubscribers = [];
    this.root.remove();
  }
}
