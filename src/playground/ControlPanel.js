import { EXPRESSION_NAMES, MOUTH_SHAPE_NAMES } from '../core/expressions.js';
import { FACE_API_SCHEMA } from '../api/commandDispatcher.js';

const COLOR_SWATCHES = [
  { label: 'Pure White', value: '#ffffff' },
  { label: 'Neon Cyan', value: '#00f0ff' },
  { label: 'Electric Violet', value: '#b86bff' },
  { label: 'Hyper Rose', value: '#ff2e93' },
  { label: 'Cyber Mint', value: '#00ffa3' },
  { label: 'Solar Amber', value: '#ffb800' },
];

const QUICK_EYE_STATES = ['open', 'squint', 'wide', 'closed'];

/**
 * Interactive developer control panel bound strictly to the public `face` API.
 * Never reaches into internal controller or SVG DOM nodes.
 */
export class ControlPanel {
  /**
   * @param {HTMLElement} container
   * @param {import('../core/Face.js').Face} face
   */
  constructor(container, face) {
    this.container = container;
    this.face = face;
    this._unsubscribers = [];
    this._cleanupHandlers = [];

    this._buildUI();
    this._bindFaceEvents();
    this.syncFromState(this.face.getState());
  }

  _buildUI() {
    this.root = document.createElement('div');
    this.root.className = 'pg-controls';

    // 1. Expressions
    const exprSection = this._createSection('Expressions');
    const exprGrid = document.createElement('div');
    exprGrid.className = 'pg-chip-grid';
    this._exprButtons = new Map();

    for (const name of EXPRESSION_NAMES) {
      const btn = this._createButton(name, 'pg-chip', () => {
        this.face.expression(name);
      });
      btn.dataset.expression = name;
      exprGrid.appendChild(btn);
      this._exprButtons.set(name, btn);
    }
    exprSection.appendChild(exprGrid);
    this.root.appendChild(exprSection);

    // 2. Eye & Blink Controls
    const eyeSection = this._createSection('Eyes & Gaze');

    const blinkRow = document.createElement('div');
    blinkRow.className = 'pg-btn-row';
    blinkRow.appendChild(this._createButton('Blink', 'pg-btn', () => this.face.blink()));
    blinkRow.appendChild(this._createButton('Blink Both', 'pg-btn', () => this.face.blinkBoth()));
    blinkRow.appendChild(this._createButton('Wink L', 'pg-btn', () => this.face.blink({ eye: 'left' })));
    blinkRow.appendChild(this._createButton('Wink R', 'pg-btn', () => this.face.blink({ eye: 'right' })));
    eyeSection.appendChild(blinkRow);

    const eyePresetRow = document.createElement('div');
    eyePresetRow.className = 'pg-btn-row pg-mt-sm';
    for (const eyeState of QUICK_EYE_STATES) {
      eyePresetRow.appendChild(
        this._createButton(`Eyes: ${eyeState}`, 'pg-btn pg-btn-subtle', () => {
          this.face.setEyes(eyeState);
        })
      );
    }
    eyeSection.appendChild(eyePresetRow);

    // 2D Gaze Pad
    const gazeWrapper = document.createElement('div');
    gazeWrapper.className = 'pg-gaze-wrapper pg-mt-md';

    this._gazePad = document.createElement('div');
    this._gazePad.className = 'pg-gaze-pad';
    this._gazePad.setAttribute('role', 'slider');
    this._gazePad.setAttribute('aria-label', 'Eye gaze target');
    this._gazePad.tabIndex = 0;

    const crosshairX = document.createElement('div');
    crosshairX.className = 'pg-gaze-axis pg-gaze-axis-x';
    const crosshairY = document.createElement('div');
    crosshairY.className = 'pg-gaze-axis pg-gaze-axis-y';
    this._gazeDot = document.createElement('div');
    this._gazeDot.className = 'pg-gaze-dot';

    this._gazePad.append(crosshairX, crosshairY, this._gazeDot);

    const gazeMeta = document.createElement('div');
    gazeMeta.className = 'pg-gaze-meta';
    this._gazeReadout = document.createElement('span');
    this._gazeReadout.className = 'pg-mono';
    this._gazeReadout.textContent = 'x: 0.00  y: 0.00';
    const centerBtn = this._createButton('Center', 'pg-btn pg-btn-subtle', () => {
      this.face.lookAt(0, 0);
    });
    gazeMeta.append(this._gazeReadout, centerBtn);

    gazeWrapper.append(this._gazePad, gazeMeta);
    eyeSection.appendChild(gazeWrapper);
    this._bindGazePad();

    this._eyeSizeSlider = this._createSlider('Eye Size', 0.5, 1.6, 0.02, 1.0, (v) => {
      this.face.setEyeSize(v);
    });
    this._eyeSpacingSlider = this._createSlider('Eye Spacing', 0.6, 1.5, 0.02, 1.0, (v) => {
      this.face.setEyeSpacing(v);
    });
    eyeSection.append(this._eyeSizeSlider.row, this._eyeSpacingSlider.row);
    this.root.appendChild(eyeSection);

    // 3. Mouth & Speech
    const mouthSection = this._createSection('Mouth & Voice');
    const mouthGrid = document.createElement('div');
    mouthGrid.className = 'pg-chip-grid';
    this._mouthButtons = new Map();

    for (const shape of MOUTH_SHAPE_NAMES) {
      const btn = this._createButton(shape, 'pg-chip', () => {
        this.face.setMouth(shape);
      });
      btn.dataset.mouth = shape;
      mouthGrid.appendChild(btn);
      this._mouthButtons.set(shape, btn);
    }
    mouthSection.appendChild(mouthGrid);

    this._mouthOpenSlider = this._createSlider('Mouth Opening', 0, 1, 0.01, 0, (v) => {
      this.face.setMouthOpen(v);
    });
    this._tongueSlider = this._createSlider('Tongue Out', 0, 1, 0.02, 0, (v) => {
      this.face.setMouth({ tongue: v });
    });
    mouthSection.append(this._mouthOpenSlider.row, this._tongueSlider.row);

    const talkRow = document.createElement('div');
    talkRow.className = 'pg-talk-row pg-mt-sm';

    this._talkLevelSlider = this._createSlider('Speech Level', 0.1, 1, 0.05, 0.65, (v) => {
      if (this.face.getState().talking) {
        this.face.talk(v);
      }
    });

    this._talkBtn = this._createButton('Start Talking', 'pg-btn pg-btn-accent', () => {
      const current = this.face.getState();
      if (current.talking) {
        this.face.stopTalking();
      } else {
        this.face.talk(Number(this._talkLevelSlider.input.value));
      }
    });
    talkRow.appendChild(this._talkBtn);
    mouthSection.append(this._talkLevelSlider.row, talkRow);
    this.root.appendChild(mouthSection);

    // 3.5. Whiskers
    const whiskerSection = this._createSection('Whiskers');

    this._whiskerLengthSlider = this._createSlider('Whisker Length', 0, 2.0, 0.05, 1.0, (v) => {
      this.face.setWhiskers({ length: v });
    });
    this._whiskerDroopSlider = this._createSlider('Whisker Droop', -1.0, 1.0, 0.05, 0, (v) => {
      this.face.setWhiskers({ droop: v });
    });
    this._whiskerSpreadSlider = this._createSlider('Whisker Spread', 0.4, 2.0, 0.05, 1.0, (v) => {
      this.face.setWhiskers({ spread: v });
    });

    const whiskerBtnRow = document.createElement('div');
    whiskerBtnRow.className = 'pg-btn-row pg-mt-sm';
    whiskerBtnRow.appendChild(
      this._createButton('Perk Up', 'pg-btn pg-btn-subtle', () => {
        this.face.setWhiskers({ droop: -0.2, spread: 1.15, angle: -3 });
      })
    );
    whiskerBtnRow.appendChild(
      this._createButton('Droop Down', 'pg-btn pg-btn-subtle', () => {
        this.face.setWhiskers({ droop: 0.45, spread: 0.85, angle: 6 });
      })
    );
    whiskerBtnRow.appendChild(
      this._createButton('Reset Whiskers', 'pg-btn pg-btn-subtle', () => {
        this.face.setWhiskers(1.0);
      })
    );

    whiskerSection.append(
      this._whiskerLengthSlider.row,
      this._whiskerDroopSlider.row,
      this._whiskerSpreadSlider.row,
      whiskerBtnRow
    );
    this.root.appendChild(whiskerSection);

    // 4. Appearance & Lifecycle
    const appearSection = this._createSection('Appearance & Behavior');

    const colorRow = document.createElement('div');
    colorRow.className = 'pg-color-row';
    this._swatchButtons = new Map();

    for (const swatch of COLOR_SWATCHES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pg-swatch';
      btn.title = `${swatch.label} (${swatch.value})`;
      btn.ariaLabel = swatch.label;
      btn.style.backgroundColor = swatch.value;
      btn.addEventListener('click', () => this.face.setColor(swatch.value));
      colorRow.appendChild(btn);
      this._swatchButtons.set(swatch.value.toLowerCase(), btn);
    }

    this._colorPicker = document.createElement('input');
    this._colorPicker.type = 'color';
    this._colorPicker.className = 'pg-color-input';
    this._colorPicker.title = 'Custom color';
    this._colorPicker.ariaLabel = 'Custom neon color';
    this._colorPicker.value = '#ffffff';
    this._colorPicker.addEventListener('input', (e) => {
      this.face.setColor(e.target.value);
    });
    colorRow.appendChild(this._colorPicker);
    appearSection.appendChild(colorRow);

    this._glowSlider = this._createSlider('Glow Intensity', 0, 1.5, 0.02, 0.8, (v) => {
      this.face.setGlow(v);
    });
    this._glowRadiusSlider = this._createSlider('Glow Radius', 0, 48, 1, 18, (v) => {
      this.face.setGlowRadius(v);
    });
    this._scaleSlider = this._createSlider('Face Scale', 0.4, 1.8, 0.02, 1.0, (v) => {
      this.face.setScale(v);
    });
    appearSection.append(this._glowSlider.row, this._glowRadiusSlider.row, this._scaleSlider.row);

    const togglesRow = document.createElement('div');
    togglesRow.className = 'pg-toggle-row pg-mt-md';

    this._idleCheckbox = document.createElement('input');
    this._idleCheckbox.type = 'checkbox';
    this._idleCheckbox.id = 'pg-idle-toggle';
    this._idleCheckbox.checked = true;
    this._idleCheckbox.addEventListener('change', (e) => {
      this.face.idle(e.target.checked);
    });

    const idleLabel = document.createElement('label');
    idleLabel.className = 'pg-toggle';
    idleLabel.htmlFor = 'pg-idle-toggle';
    const idleText = document.createElement('span');
    idleText.textContent = 'Idle Animation';
    idleLabel.append(this._idleCheckbox, idleText);

    this._sleepBtn = this._createButton('Sleep', 'pg-btn', () => {
      if (this.face.getState().sleeping) {
        this.face.wake();
      } else {
        this.face.sleep();
      }
    });

    togglesRow.append(idleLabel, this._sleepBtn);
    appearSection.appendChild(togglesRow);

    const actionRow = document.createElement('div');
    actionRow.className = 'pg-btn-row pg-mt-sm';
    actionRow.appendChild(
      this._createButton('Stop Animation', 'pg-btn pg-btn-subtle', () => {
        this.face.stopAnimation();
      })
    );
    actionRow.appendChild(
      this._createButton('Reset Face', 'pg-btn pg-btn-danger', () => {
        this.face.reset();
      })
    );
    appearSection.appendChild(actionRow);

    this.root.appendChild(appearSection);

    // 5. Show Text
    const textSection = this._createSection('Show Text');
    this._showTextColorCustomized = false;

    this._textMsgInput = document.createElement('input');
    this._textMsgInput.type = 'text';
    this._textMsgInput.className = 'pg-text-input';
    this._textMsgInput.value = '';
    this._textMsgInput.placeholder = 'Message...';
    this._textMsgInput.setAttribute('aria-label', 'Show text message');

    const textMetaRow = document.createElement('div');
    textMetaRow.className = 'pg-text-meta-row';

    const durLabel = document.createElement('label');
    durLabel.className = 'pg-inline-field';
    const durSpan = document.createElement('span');
    durSpan.textContent = 'Duration (ms)';
    this._textDurationInput = document.createElement('input');
    this._textDurationInput.type = 'text';
    this._textDurationInput.inputMode = 'numeric';
    this._textDurationInput.className = 'pg-text-input pg-duration-input';
    this._textDurationInput.value = '1000';
    this._textDurationInput.placeholder = '1000';
    this._textDurationInput.setAttribute('aria-label', 'Show text duration in ms');
    durLabel.append(durSpan, this._textDurationInput);

    const textColorLabel = document.createElement('label');
    textColorLabel.className = 'pg-inline-field';
    const textColorSpan = document.createElement('span');
    textColorSpan.textContent = 'Color';
    this._textColorPicker = document.createElement('input');
    this._textColorPicker.type = 'color';
    this._textColorPicker.className = 'pg-color-input';
    this._textColorPicker.value = '#ffffff';
    this._textColorPicker.setAttribute('aria-label', 'Show text color');
    this._textColorPicker.addEventListener('input', () => {
      this._showTextColorCustomized = true;
    });
    textColorLabel.append(textColorSpan, this._textColorPicker);

    const speakLabel = document.createElement('label');
    speakLabel.className = 'pg-toggle';
    this._textSpeakCheckbox = document.createElement('input');
    this._textSpeakCheckbox.type = 'checkbox';
    this._textSpeakCheckbox.checked = true;
    const speakSpan = document.createElement('span');
    speakSpan.textContent = 'Speak';
    speakLabel.append(this._textSpeakCheckbox, speakSpan);

    textMetaRow.append(durLabel, textColorLabel, speakLabel);

    const triggerShowText = () => {
      const msg = this._textMsgInput.value;
      const rawDur = this._textDurationInput.value.trim();
      const duration = rawDur === '' ? undefined : Number(rawDur);
      const color = this._showTextColorCustomized ? this._textColorPicker.value : undefined;
      const speak = this._textSpeakCheckbox.checked;
      this.face.showText(msg, duration, color, speak);
    };

    const onTextKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerShowText();
      }
    };
    this._textMsgInput.addEventListener('keydown', onTextKeyDown);
    this._textDurationInput.addEventListener('keydown', onTextKeyDown);
    this._cleanupHandlers.push(() => {
      this._textMsgInput.removeEventListener('keydown', onTextKeyDown);
      this._textDurationInput.removeEventListener('keydown', onTextKeyDown);
    });

    const textBtnRow = document.createElement('div');
    textBtnRow.className = 'pg-btn-row pg-mt-sm';
    this._showTextBtn = this._createButton('Show Text', 'pg-btn pg-btn-accent', triggerShowText);
    this._resetTextBtn = this._createButton('Reset', 'pg-btn pg-btn-subtle', () => {
      this._textMsgInput.value = '';
      this._textDurationInput.value = '1000';
      this._showTextColorCustomized = false;
      const faceColor = this.face.getState().color;
      if (/^#[0-9a-f]{6}$/i.test(faceColor)) {
        this._textColorPicker.value = faceColor;
      } else {
        this._textColorPicker.value = '#ffffff';
      }
      this._textSpeakCheckbox.checked = true;
    });
    textBtnRow.append(this._showTextBtn, this._resetTextBtn);

    textSection.append(this._textMsgInput, textMetaRow, textBtnRow);
    this.root.appendChild(textSection);

    // 6. Start API Endpoint Server
    this._buildApiServerSection();

    this.container.appendChild(this.root);
  }

  _buildApiServerSection() {
    const apiSection = this._createSection('API Endpoint Server');
    const apiBridge = globalThis.desktop?.apiServer;
    const defaultHost = FACE_API_SCHEMA.defaultHost || '127.0.0.1';
    const defaultPort = FACE_API_SCHEMA.defaultPort || 5432;

    const statusRow = document.createElement('div');
    statusRow.className = 'pg-api-status-row';

    const statusBadge = document.createElement('span');
    statusBadge.className = 'pg-api-status';
    this._apiStatusDot = document.createElement('span');
    this._apiStatusDot.className = 'pg-api-dot';
    this._apiStatusLabel = document.createElement('span');
    this._apiStatusLabel.textContent = 'Stopped';
    statusBadge.append(this._apiStatusDot, this._apiStatusLabel);

    this._apiUrlLabel = document.createElement('span');
    this._apiUrlLabel.className = 'pg-mono pg-api-url';
    this._apiUrlLabel.textContent = `${this._formatHostForUrl(defaultHost)}:${defaultPort}`;

    statusRow.append(statusBadge, this._apiUrlLabel);

    const controlRow = document.createElement('div');
    controlRow.className = 'pg-api-control-row';

    const hostLabel = document.createElement('label');
    hostLabel.className = 'pg-inline-field pg-api-host-field';
    const hostSpan = document.createElement('span');
    hostSpan.textContent = 'Host';
    this._apiHostInput = document.createElement('input');
    this._apiHostInput.type = 'text';
    this._apiHostInput.id = 'pg-api-host';
    this._apiHostInput.className = 'pg-text-input pg-host-input';
    this._apiHostInput.value = defaultHost;
    this._apiHostInput.placeholder = defaultHost;
    this._apiHostInput.setAttribute('aria-label', 'API server host');
    hostLabel.append(hostSpan, this._apiHostInput);

    const portLabel = document.createElement('label');
    portLabel.className = 'pg-inline-field';
    const portSpan = document.createElement('span');
    portSpan.textContent = 'Port';
    this._apiPortInput = document.createElement('input');
    this._apiPortInput.type = 'text';
    this._apiPortInput.inputMode = 'numeric';
    this._apiPortInput.id = 'pg-api-port';
    this._apiPortInput.className = 'pg-text-input pg-port-input';
    this._apiPortInput.value = String(defaultPort);
    this._apiPortInput.placeholder = String(defaultPort);
    this._apiPortInput.setAttribute('aria-label', 'API server port');
    portLabel.append(portSpan, this._apiPortInput);

    controlRow.append(hostLabel, portLabel);

    const toggleRow = document.createElement('div');
    toggleRow.className = 'pg-talk-row pg-mt-sm';
    this._apiToggleBtn = this._createButton(
      'Start API Endpoint Server',
      'pg-btn pg-btn-accent pg-api-toggle-btn',
      () => this._toggleApiServer()
    );
    this._apiToggleBtn.id = 'pg-api-toggle-btn';
    toggleRow.appendChild(this._apiToggleBtn);

    const actionRow = document.createElement('div');
    actionRow.className = 'pg-btn-row pg-mt-sm';

    this._apiCopyBtn = this._createButton('Copy URL', 'pg-btn pg-btn-subtle', async () => {
      const host = this._resolveHostInput() ?? defaultHost;
      const port = this._resolvePortInput() ?? defaultPort;
      const url = this._formatApiBaseUrl(host, port);
      try {
        await navigator.clipboard?.writeText(url);
        this._apiCopyBtn.textContent = 'Copied';
        setTimeout(() => {
          if (this._apiCopyBtn.isConnected) {
            this._apiCopyBtn.textContent = 'Copy URL';
          }
        }, 1200);
      } catch {
        this._setApiMessage(`Endpoint: ${url}`, false);
      }
    });

    this._apiSchemaOpen = false;
    this._apiSchemaBtn = this._createButton('Schema', 'pg-btn pg-btn-subtle', () => {
      this._apiSchemaOpen = !this._apiSchemaOpen;
      if (this._apiSchemaOpen) {
        this._apiSchemaBox.textContent = this._formatSchemaPreview();
      }
      this._apiSchemaBox.hidden = !this._apiSchemaOpen;
      this._apiSchemaBtn.classList.toggle('is-active', this._apiSchemaOpen);
    });

    actionRow.append(this._apiCopyBtn, this._apiSchemaBtn);

    this._apiMessageEl = document.createElement('div');
    this._apiMessageEl.className = 'pg-api-message';
    this._apiMessageEl.hidden = true;

    this._apiSchemaBox = document.createElement('pre');
    this._apiSchemaBox.className = 'pg-api-schema-preview';
    this._apiSchemaBox.hidden = true;
    this._apiSchemaBox.textContent = this._formatSchemaPreview();

    apiSection.append(
      statusRow,
      controlRow,
      toggleRow,
      actionRow,
      this._apiMessageEl,
      this._apiSchemaBox
    );
    this.root.appendChild(apiSection);

    this._apiRunning = false;
    this._apiBusy = false;

    const onEndpointInput = () => {
      if (!this._apiRunning) {
        this._refreshStoppedApiPreview();
      }
    };
    this._apiHostInput.addEventListener('input', onEndpointInput);
    this._apiPortInput.addEventListener('input', onEndpointInput);
    this._cleanupHandlers.push(() => {
      this._apiHostInput.removeEventListener('input', onEndpointInput);
      this._apiPortInput.removeEventListener('input', onEndpointInput);
    });

    if (!apiBridge) {
      this._apiToggleBtn.disabled = true;
      this._setApiMessage('Desktop (Electron) mode required to bind HTTP server.', false);
      return;
    }

    const onEndpointKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!this._apiRunning) {
          this._toggleApiServer();
        }
      }
    };
    this._apiHostInput.addEventListener('keydown', onEndpointKeyDown);
    this._apiPortInput.addEventListener('keydown', onEndpointKeyDown);
    this._cleanupHandlers.push(() => {
      this._apiHostInput.removeEventListener('keydown', onEndpointKeyDown);
      this._apiPortInput.removeEventListener('keydown', onEndpointKeyDown);
    });

    apiBridge.getStatus().then((status) => this._applyApiStatus(status)).catch(() => {});
    const unsubStatus = apiBridge.onStatusChange((status) => this._applyApiStatus(status));
    this._unsubscribers.push(unsubStatus);
  }

  _formatHostForUrl(host) {
    return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  }

  _formatApiBaseUrl(host, port) {
    return `http://${this._formatHostForUrl(host)}:${port}`;
  }

  _refreshStoppedApiPreview() {
    const defaultHost = FACE_API_SCHEMA.defaultHost || '127.0.0.1';
    const defaultPort = FACE_API_SCHEMA.defaultPort || 5432;
    const host = this._resolveHostInput() ?? defaultHost;
    const port = this._resolvePortInput() ?? defaultPort;
    this._apiUrlLabel.textContent = `${this._formatHostForUrl(host)}:${port}`;
    if (this._apiSchemaOpen) {
      this._apiSchemaBox.textContent = this._formatSchemaPreview();
    }
  }

  _resolveHostInput() {
    const defaultHost = FACE_API_SCHEMA.defaultHost || '127.0.0.1';
    let raw = this._apiHostInput.value.trim();
    if (!raw) return defaultHost;
    if (raw.startsWith('[') && raw.endsWith(']')) {
      const inner = raw.slice(1, -1);
      if (!inner.includes(':')) return null;
      raw = inner;
    }
    if (/[\s/?#@]/.test(raw) || raw.includes('://')) return null;
    try {
      const parsed = new URL(`http://${this._formatHostForUrl(raw)}:${FACE_API_SCHEMA.defaultPort || 5432}`);
      if (!parsed.hostname) return null;
    } catch {
      return null;
    }
    return raw;
  }

  _resolvePortInput() {
    const raw = this._apiPortInput.value.trim();
    if (!raw) return FACE_API_SCHEMA.defaultPort || 5432;
    if (!/^\d+$/.test(raw)) return null;
    const num = Number(raw);
    if (!Number.isInteger(num) || num < 1 || num > 65535) return null;
    return num;
  }

  async _toggleApiServer() {
    const apiBridge = globalThis.desktop?.apiServer;
    if (!apiBridge || this._apiBusy) return;

    this._apiBusy = true;
    this._apiToggleBtn.disabled = true;
    this._setApiMessage('', false);

    try {
      if (this._apiRunning) {
        const res = await apiBridge.stop();
        this._applyApiStatus(res);
      } else {
        const host = this._resolveHostInput();
        if (host === null) {
          this._setApiMessage('Host must be a valid hostname or IP address.', true);
          return;
        }
        const port = this._resolvePortInput();
        if (port === null) {
          this._setApiMessage('Port must be an integer between 1 and 65535.', true);
          return;
        }
        const res = await apiBridge.start({ host, port });
        this._applyApiStatus(res);
        if (res && res.ok === false && res.error) {
          this._setApiMessage(res.error, true);
        }
      }
    } catch (err) {
      this._setApiMessage(err?.message || String(err), true);
    } finally {
      this._apiBusy = false;
      this._apiToggleBtn.disabled = false;
    }
  }

  _applyApiStatus(status) {
    if (!status) return;
    this._apiRunning = Boolean(status.running);
    const defaultHost = FACE_API_SCHEMA.defaultHost || '127.0.0.1';
    const defaultPort = FACE_API_SCHEMA.defaultPort || 5432;
    const host = status.host || defaultHost;
    const port = status.port || defaultPort;

    this._apiStatusDot.classList.toggle('is-running', this._apiRunning);
    this._apiStatusLabel.textContent = this._apiRunning ? 'Running' : 'Stopped';
    this._apiToggleBtn.textContent = this._apiRunning
      ? 'Stop API Endpoint Server'
      : 'Start API Endpoint Server';
    this._apiToggleBtn.classList.toggle('is-active', this._apiRunning);
    this._apiHostInput.disabled = this._apiRunning;
    this._apiPortInput.disabled = this._apiRunning;
    if (this._apiRunning || !this._apiHostInput.value.trim()) {
      this._apiHostInput.value = host;
    }
    if (this._apiRunning || !this._apiPortInput.value.trim()) {
      this._apiPortInput.value = String(port);
    }
    const displayHost = this._apiRunning ? host : (this._resolveHostInput() ?? host);
    const displayPort = this._apiRunning ? port : (this._resolvePortInput() ?? port);
    this._apiUrlLabel.textContent = this._apiRunning
      ? this._formatApiBaseUrl(displayHost, displayPort)
      : `${this._formatHostForUrl(displayHost)}:${displayPort}`;
    if (this._apiSchemaOpen) {
      this._apiSchemaBox.textContent = this._formatSchemaPreview();
    }
    if (status.lastError) {
      this._setApiMessage(status.lastError, true);
    } else if (this._apiRunning) {
      this._setApiMessage('', false);
    }
  }

  _setApiMessage(msg, isError) {
    if (!this._apiMessageEl) return;
    if (!msg) {
      this._apiMessageEl.hidden = true;
      this._apiMessageEl.textContent = '';
      this._apiMessageEl.classList.remove('is-error');
      return;
    }
    this._apiMessageEl.hidden = false;
    this._apiMessageEl.textContent = msg;
    this._apiMessageEl.classList.toggle('is-error', Boolean(isError));
  }

  _formatSchemaPreview() {
    const defaultHost = FACE_API_SCHEMA.defaultHost || '127.0.0.1';
    const defaultPort = FACE_API_SCHEMA.defaultPort || 5432;
    const host = this._resolveHostInput?.() ?? defaultHost;
    const port = this._resolvePortInput?.() ?? defaultPort;
    const baseUrl = this._formatApiBaseUrl(host, port);
    const actionLines = Object.entries(FACE_API_SCHEMA.actions).map(([name, spec]) => {
      const sig = (spec.params || [])
        .map((p) => (p.required ? p.name : `${p.name}?`))
        .join(', ');
      return `POST /api/${name}(${sig})`;
    });

    return [
      `Schema v${FACE_API_SCHEMA.version} (default ${defaultHost}:${defaultPort})`,
      `GET  ${baseUrl}/health`,
      `GET  ${baseUrl}/schema`,
      `GET  ${baseUrl}/state`,
      `POST ${baseUrl}/api/call`,
      `POST ${baseUrl}/api/batch`,
      '--- Actions ---',
      ...actionLines,
    ].join('\n');
  }

  _createSection(title) {
    const section = document.createElement('section');
    section.className = 'pg-section';
    const heading = document.createElement('h2');
    heading.className = 'pg-section-title';
    heading.textContent = title;
    section.appendChild(heading);
    return section;
  }

  _createButton(label, className, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  _createSlider(label, min, max, step, initialValue, onInput) {
    const row = document.createElement('div');
    row.className = 'pg-slider-row pg-mt-sm';

    const header = document.createElement('div');
    header.className = 'pg-slider-header';

    const nameEl = document.createElement('span');
    nameEl.textContent = label;

    const valueEl = document.createElement('span');
    valueEl.className = 'pg-mono';
    valueEl.textContent = Number(initialValue).toFixed(step >= 1 ? 0 : 2);

    header.append(nameEl, valueEl);

    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'pg-slider';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(initialValue);

    input.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      valueEl.textContent = val.toFixed(step >= 1 ? 0 : 2);
      onInput(val);
    });

    row.append(header, input);
    return { row, input, valueEl, decimals: step >= 1 ? 0 : 2 };
  }

  _bindGazePad() {
    let dragging = false;

    const updateFromPointer = (clientX, clientY, isDrag = false) => {
      const rect = this._gazePad.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / rect.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / rect.height) * 2 - 1));
      const targetX = Number(nx.toFixed(2));
      const targetY = Number(ny.toFixed(2));
      if (isDrag) {
        // High-responsiveness smooth tracking while dragging across the pad
        this.face.lookAt(targetX, targetY, { duration: 60, easing: 'easeOutQuad', blink: false });
      } else {
        // Natural saccade with biological distance-adaptive timing and gaze-evoked blink
        this.face.lookAt(targetX, targetY);
      }
    };

    const onPointerDown = (e) => {
      dragging = true;
      this._gazePad.setPointerCapture(e.pointerId);
      updateFromPointer(e.clientX, e.clientY, false);
    };

    const onPointerMove = (e) => {
      if (!dragging) return;
      updateFromPointer(e.clientX, e.clientY, true);
    };

    const onPointerUp = (e) => {
      if (!dragging) return;
      dragging = false;
      if (this._gazePad.hasPointerCapture(e.pointerId)) {
        this._gazePad.releasePointerCapture(e.pointerId);
      }
    };

    const onKeyDown = (e) => {
      const step = 0.15;
      const { x, y } = this.face.getState().gaze;
      if (e.key === 'ArrowLeft') { e.preventDefault(); this.face.lookAt(Number(Math.max(-1, x - step).toFixed(2)), y); }
      if (e.key === 'ArrowRight') { e.preventDefault(); this.face.lookAt(Number(Math.min(1, x + step).toFixed(2)), y); }
      if (e.key === 'ArrowUp') { e.preventDefault(); this.face.lookAt(x, Number(Math.max(-1, y - step).toFixed(2))); }
      if (e.key === 'ArrowDown') { e.preventDefault(); this.face.lookAt(x, Number(Math.min(1, y + step).toFixed(2))); }
    };

    this._gazePad.addEventListener('pointerdown', onPointerDown);
    this._gazePad.addEventListener('pointermove', onPointerMove);
    this._gazePad.addEventListener('pointerup', onPointerUp);
    this._gazePad.addEventListener('pointercancel', onPointerUp);
    this._gazePad.addEventListener('keydown', onKeyDown);

    this._cleanupHandlers.push(() => {
      this._gazePad.removeEventListener('pointerdown', onPointerDown);
      this._gazePad.removeEventListener('pointermove', onPointerMove);
      this._gazePad.removeEventListener('pointerup', onPointerUp);
      this._gazePad.removeEventListener('pointercancel', onPointerUp);
      this._gazePad.removeEventListener('keydown', onKeyDown);
    });
  }

  _bindFaceEvents() {
    const onStateChange = ({ state }) => this.syncFromState(state);
    this.face.on('stateChange', onStateChange);
    this._unsubscribers.push(() => this.face.off('stateChange', onStateChange));
  }

  /**
   * Keep playground controls synchronized even when commands come from Console.
   * @param {object} state
   */
  syncFromState(state) {
    for (const [name, btn] of this._exprButtons.entries()) {
      btn.classList.toggle('is-active', name === state.expression && !state.sleeping);
    }

    for (const [shape, btn] of this._mouthButtons.entries()) {
      btn.classList.toggle('is-active', shape === state.mouthShape);
    }

    const activeColor = state.color.toLowerCase();
    for (const [hex, btn] of this._swatchButtons.entries()) {
      btn.classList.toggle('is-active', hex === activeColor);
    }
    if (/^#[0-9a-f]{6}$/i.test(state.color)) {
      this._colorPicker.value = state.color;
      if (!this._showTextColorCustomized && this._textColorPicker) {
        this._textColorPicker.value = state.color;
      }
    }

    this._syncSlider(this._eyeSizeSlider, state.eyeSize);
    this._syncSlider(this._eyeSpacingSlider, state.eyeSpacing);
    this._syncSlider(this._mouthOpenSlider, state.mouthOpen);
    if (this._tongueSlider) {
      this._syncSlider(this._tongueSlider, state.mouth?.tongue ?? 0);
    }
    this._syncSlider(this._glowSlider, state.glowIntensity);
    this._syncSlider(this._glowRadiusSlider, state.glowRadius);
    this._syncSlider(this._scaleSlider, state.scale);

    if (state.leftWhisker) {
      if (this._whiskerLengthSlider) this._syncSlider(this._whiskerLengthSlider, state.leftWhisker.length ?? 1.0);
      if (this._whiskerDroopSlider) this._syncSlider(this._whiskerDroopSlider, state.leftWhisker.droop ?? 0);
      if (this._whiskerSpreadSlider) this._syncSlider(this._whiskerSpreadSlider, state.leftWhisker.spread ?? 1.0);
    }

    const gx = state.gaze.x;
    const gy = state.gaze.y;
    this._gazeDot.style.left = `${((gx + 1) * 0.5 * 100).toFixed(1)}%`;
    this._gazeDot.style.top = `${((gy + 1) * 0.5 * 100).toFixed(1)}%`;
    this._gazeReadout.textContent = `x: ${gx.toFixed(2)}  y: ${gy.toFixed(2)}`;

    this._idleCheckbox.checked = Boolean(state.idle);
    this._talkBtn.textContent = state.talking ? 'Stop Talking' : 'Start Talking';
    this._talkBtn.classList.toggle('is-active', Boolean(state.talking));

    this._sleepBtn.textContent = state.sleeping ? 'Wake' : 'Sleep';
    this._sleepBtn.classList.toggle('is-active', Boolean(state.sleeping));
  }

  _syncSlider(sliderObj, val) {
    sliderObj.input.value = String(val);
    sliderObj.valueEl.textContent = Number(val).toFixed(sliderObj.decimals);
  }

  destroy() {
    for (const unsub of this._unsubscribers) unsub();
    for (const cleanup of this._cleanupHandlers) cleanup();
    this._unsubscribers = [];
    this._cleanupHandlers = [];
    this.root.remove();
  }
}
