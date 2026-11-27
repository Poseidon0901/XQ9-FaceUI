import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electronBinary = require('electron');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolve(true));
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this._nextId = 1;
    this._pending = new Map();
    this.exceptions = [];
    this.consoleErrors = [];
    this._ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id) {
        const entry = this._pending.get(msg.id);
        if (entry) {
          this._pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(msg.error.message));
          else entry.resolve(msg.result);
        }
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(msg.params);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        this.consoleErrors.push(msg.params);
      }
    });
    this.ws.addEventListener('close', () => {
      for (const { reject } of this._pending.values()) {
        reject(new Error('CDP WebSocket closed'));
      }
      this._pending.clear();
    });
  }

  async connect() {
    await this._ready;
    await this.call('Runtime.enable');
    await this.call('Page.enable');
  }

  call(method, params = {}) {
    const id = this._nextId++;
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.call('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Renderer exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`
      );
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

export async function runElectronTests() {
  const dbgPort = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'neon-face-electron-'));

  const child = spawn(
    electronBinary,
    [
      '.',
      '--allow-multi-instance',
      `--remote-debugging-port=${dbgPort}`,
      `--user-data-dir=${userDataDir}`,
    ],
    {
      cwd: PROJECT_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });

  let cdp = null;
  const results = [];
  const check = (name, cond, detail = '') => {
    results.push({ name, passed: Boolean(cond), detail: cond ? '' : detail });
    if (!cond) {
      throw new Error(`Electron test failed: ${name} ${detail}`);
    }
  };

  try {
    // Wait for Electron CDP target
    let pageTarget = null;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${dbgPort}/json/list`);
        const targets = await res.json();
        pageTarget = targets.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (pageTarget) break;
      } catch {
        // retry
      }
      await wait(150);
    }
    assert.ok(pageTarget, `Electron page target did not appear. stderr:\n${stderrBuf}`);

    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();

    // Wait for desktop bridge & Face Engine mount
    await cdp.eval(`(async () => {
      for (let i = 0; i < 40; i++) {
        if (window.desktop?.isElectron && window.face) return true;
        await new Promise(r => setTimeout(r, 50));
      }
      return false;
    })()`);

    // 1. Preload & Sandbox Security Verification
    const sec = await cdp.eval(`(() => ({
      hasDesktop: Boolean(window.desktop && window.desktop.isElectron),
      noRequire: typeof window.require === 'undefined',
      noProcess: typeof window.process === 'undefined',
      noBuffer: typeof window.Buffer === 'undefined',
      noRawIpc: window.desktop?.ipcRenderer === undefined,
      popupBlocked: window.open('https://example.com') === null
    }))()`);
    check(
      'Security defaults (contextIsolation, sandbox, no Node/ipcRenderer, popups blocked)',
      sec.hasDesktop && sec.noRequire && sec.noProcess && sec.noBuffer && sec.noRawIpc && sec.popupBlocked,
      JSON.stringify(sec)
    );

    // 2. Solid black rounded-corner background, avatar collapse, and drag/no-drag regions
    const ui = await cdp.eval(`(() => {
      const shellStyle = getComputedStyle(document.querySelector('.pg-shell'));
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const stageBg = getComputedStyle(document.querySelector('.neon-face-stage')).backgroundColor;
      const stageDrag = getComputedStyle(document.querySelector('.pg-stage-pane')).webkitAppRegion;
      const barDrag = getComputedStyle(document.querySelector('.pg-desktop-bar')).webkitAppRegion;
      const dockDrag = getComputedStyle(document.querySelector('.pg-dock')).webkitAppRegion;
      const collapsed = document.getElementById('playground-shell').classList.contains('is-panel-collapsed');
      return {
        bodyBg,
        shellBg: shellStyle.backgroundColor,
        shellRadius: shellStyle.borderRadius,
        stageBg,
        stageDrag,
        barDrag,
        dockDrag,
        collapsed,
      };
    })()`);
    check(
      'Solid black rounded background, avatar collapse, and drag/no-drag regions',
      ui.bodyBg === 'rgba(0, 0, 0, 0)' &&
        ui.shellBg === 'rgb(0, 0, 0)' &&
        ui.shellRadius === '22px' &&
        ui.stageBg === 'rgb(0, 0, 0)' &&
        ui.stageDrag === 'drag' &&
        ui.barDrag === 'no-drag' &&
        ui.dockDrag === 'no-drag' &&
        ui.collapsed === true,
      JSON.stringify(ui)
    );

    // 3. Initial window state, Always-on-Top, Fullscreen, Controls expansion, Hide/Show
    const initState = await cdp.eval(`(async () => {
      for (let i = 0; i < 40; i++) {
        const s = await window.desktop.getState();
        if (s.visible) return s;
        await new Promise(r => setTimeout(r, 50));
      }
      return window.desktop.getState();
    })()`);
    check(
      'Initial Electron window bounds, visibility, tray, and always-on-top',
      initState.visible === true &&
        initState.alwaysOnTop === true &&
        initState.fullscreen === false &&
        initState.controlsExpanded === false &&
        initState.trayActive === true &&
        initState.bounds.width >= 240 &&
        initState.bounds.height >= 200,
      JSON.stringify(initState)
    );

    const aotOff = await cdp.eval(`window.desktop.setAlwaysOnTop(false)`);
    const aotOn = await cdp.eval(`window.desktop.setAlwaysOnTop(true)`);
    check('Always-on-top toggles cleanly via IPC', aotOff === false && aotOn === true);

    const resizedBounds = await cdp.eval(`window.desktop.setBounds({ width: 480, height: 390 })`);
    const restoredBounds = await cdp.eval(`window.desktop.setBounds({ width: 420, height: 340 })`);
    check(
      'Custom edge resize setBounds updates and restores window dimensions cleanly',
      resizedBounds.width === 480 &&
        resizedBounds.height === 390 &&
        restoredBounds.width === 420 &&
        restoredBounds.height === 340,
      JSON.stringify({ resizedBounds, restoredBounds })
    );

    const fsOn = await cdp.eval(`window.desktop.setFullscreen(true)`);
    await wait(120);
    const fsDomOn = await cdp.eval(`({
      hasClass: document.documentElement.classList.contains('is-fullscreen'),
      radius: getComputedStyle(document.querySelector('.pg-shell')).borderRadius,
      btnText: document.getElementById('desktop-fullscreen-btn').textContent.trim()
    })`);
    const fsOff = await cdp.eval(`window.desktop.setFullscreen(false)`);
    await wait(120);
    const fsDomOff = await cdp.eval(`({
      hasClass: document.documentElement.classList.contains('is-fullscreen'),
      radius: getComputedStyle(document.querySelector('.pg-shell')).borderRadius
    })`);
    check(
      'Fullscreen toggles cleanly and updates rounded corners',
      fsOn === true &&
        fsDomOn.hasClass === true &&
        fsDomOn.radius === '0px' &&
        fsDomOn.btnText === 'Exit' &&
        fsOff === false &&
        fsDomOff.hasClass === false &&
        fsDomOff.radius === '22px',
      JSON.stringify({ fsOn, fsDomOn, fsOff, fsDomOff })
    );

    // 4. 3-second auto-hide & cursor hover reappear for desktop buttons
    const initialBarVisible = await cdp.eval(
      `!document.getElementById('desktop-controls').classList.contains('is-auto-hidden')`
    );
    await wait(3250);
    const hiddenAfter3s = await cdp.eval(
      `document.getElementById('desktop-controls').classList.contains('is-auto-hidden')`
    );
    const revealedOnHover = await cdp.eval(`(() => {
      const bar = document.getElementById('desktop-controls');
      bar.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
      return !bar.classList.contains('is-auto-hidden');
    })()`);
    await cdp.eval(`(() => {
      const bar = document.getElementById('desktop-controls');
      bar.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
    })()`);
    await wait(3250);
    const hiddenAfterLeave = await cdp.eval(
      `document.getElementById('desktop-controls').classList.contains('is-auto-hidden')`
    );
    check(
      'Desktop buttons auto-hide after 3s away and reappear on pointer hover',
      initialBarVisible && hiddenAfter3s && revealedOnHover && hiddenAfterLeave,
      JSON.stringify({ initialBarVisible, hiddenAfter3s, revealedOnHover, hiddenAfterLeave })
    );

    const expandedState = await cdp.eval(`window.desktop.setControlsExpanded(true)`);
    await wait(120);
    const expandedDom = await cdp.eval(`(() => ({
      expanded: document.getElementById('playground-shell').classList.contains('is-controls-open'),
      notCollapsed: !document.getElementById('playground-shell').classList.contains('is-panel-collapsed')
    }))()`);
    const collapsedState = await cdp.eval(`window.desktop.setControlsExpanded(false)`);
    check(
      'Controls toggle resizes window and restores compact avatar bounds',
      expandedState.controlsExpanded === true &&
        expandedState.bounds.width > initState.bounds.width &&
        expandedDom.expanded &&
        expandedDom.notCollapsed &&
        collapsedState.controlsExpanded === false &&
        collapsedState.bounds.width <= initState.bounds.width + 10,
      JSON.stringify({ initState, expandedState, expandedDom, collapsedState })
    );

    await cdp.eval(`window.desktop.hide()`);
    const hiddenState = await cdp.eval(`window.desktop.getState()`);
    await cdp.eval(`window.desktop.show()`);
    const shownState = await cdp.eval(`window.desktop.getState()`);
    check(
      'Hide and Show window lifecycle works',
      hiddenState.visible === false && shownState.visible === true,
      JSON.stringify({ hiddenState, shownState })
    );

    // 4. Face Engine API inside Electron
    const faceOk = await cdp.eval(`(async () => {
      await face.expression('curious', { duration: 40 });
      await face.blink({ duration: 50 });
      face.lookAt(0.5, -0.3, { duration: 20 });
      face.talk(0.7);
      await new Promise(r => setTimeout(r, 80));
      face.stopTalking();
      const s = face.getState();
      face.reset({ immediate: true });
      return s.expression === 'curious' && Math.abs(s.gaze.x - 0.5) < 0.05;
    })()`);
    check('Face Engine expressions, blink, gaze, talk, reset work in Electron', faceOk);

    // 5. API Endpoint Server UI, start/stop lifecycle, schema & HTTP execution
    const apiInit = await cdp.eval(`(async () => {
      const status = await window.desktop.apiServer.getStatus();
      const hostInput = document.getElementById('pg-api-host');
      const portInput = document.getElementById('pg-api-port');
      const toggleBtn = document.getElementById('pg-api-toggle-btn');
      return {
        status,
        hostValue: hostInput?.value,
        portValue: portInput?.value,
        btnText: toggleBtn?.textContent?.trim(),
      };
    })()`);
    check(
      'API Endpoint Server defaults to 127.0.0.1:5432 in Controls and starts stopped',
      apiInit.status?.running === false &&
        apiInit.status?.host === '127.0.0.1' &&
        apiInit.status?.defaultHost === '127.0.0.1' &&
        apiInit.status?.defaultPort === 5432 &&
        apiInit.hostValue === '127.0.0.1' &&
        apiInit.portValue === '5432' &&
        apiInit.btnText === 'Start API Endpoint Server',
      JSON.stringify(apiInit)
    );

    const apiPort = (await isPortAvailable(5432)) ? 5432 : await getFreePort();
    const startUiRes = await cdp.eval(`(async () => {
      const hostInput = document.getElementById('pg-api-host');
      const portInput = document.getElementById('pg-api-port');
      const toggleBtn = document.getElementById('pg-api-toggle-btn');
      hostInput.value = '127.0.0.1';
      portInput.value = '${apiPort}';
      toggleBtn.click();
      for (let i = 0; i < 30; i++) {
        const s = await window.desktop.apiServer.getStatus();
        if (s.running) {
          return {
            status: s,
            btnText: toggleBtn.textContent.trim(),
            hostDisabled: hostInput.disabled,
            portDisabled: portInput.disabled,
          };
        }
        await new Promise(r => setTimeout(r, 50));
      }
      return { status: await window.desktop.apiServer.getStatus() };
    })()`);
    check(
      'Controls Start API Endpoint Server button starts HTTP server cleanly',
      startUiRes.status?.running === true &&
        startUiRes.status?.host === '127.0.0.1' &&
        startUiRes.status?.port === apiPort &&
        startUiRes.btnText === 'Stop API Endpoint Server' &&
        startUiRes.hostDisabled === true &&
        startUiRes.portDisabled === true,
      JSON.stringify(startUiRes)
    );

    const baseUrl = `http://127.0.0.1:${apiPort}`;
    const healthRes = await fetch(`${baseUrl}/health`).then((r) => r.json());
    const schemaRes = await fetch(`${baseUrl}/schema`).then((r) => r.json());
    const exprHttp = await fetch(`${baseUrl}/api/expression`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'happy', options: { duration: 30 } }),
    }).then((r) => r.json());
    const callHttp = await fetch(`${baseUrl}/api/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'lookAt', params: { x: 0.45, y: -0.25, options: { duration: 0 } } }),
    }).then((r) => r.json());
    const textHttp = await fetch(`${baseUrl}/api/showText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msg: 'API Test', duration: 90, speak: false }),
    }).then((r) => r.json());
    const stateHttp = await fetch(`${baseUrl}/state`).then((r) => r.json());
    const badHttp = await fetch(`${baseUrl}/api/expression`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'invalid_mood' }),
    });
    const unknownHttp = await fetch(`${baseUrl}/api/destroy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const batchHttp = await fetch(`${baseUrl}/api/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'sequence',
        steps: [{ action: 'reset', params: { immediate: true } }],
      }),
    }).then((r) => r.json());

    check(
      'API Endpoint Server serves health, schema, state, actions, batch, and validates errors',
      healthRes.ok === true &&
        healthRes.host === '127.0.0.1' &&
        healthRes.port === apiPort &&
        schemaRes.defaultHost === '127.0.0.1' &&
        schemaRes.defaultPort === 5432 &&
        Boolean(schemaRes.actions?.expression) &&
        exprHttp.ok === true &&
        exprHttp.state?.expression === 'happy' &&
        callHttp.ok === true &&
        Math.abs(callHttp.state?.gaze?.x - 0.45) < 0.01 &&
        textHttp.ok === true &&
        textHttp.result?.shown === true &&
        stateHttp.ok === true &&
        stateHttp.state?.expression === 'happy' &&
        badHttp.status === 400 &&
        unknownHttp.status === 404 &&
        batchHttp.ok === true &&
        batchHttp.state?.expression === 'neutral',
      JSON.stringify({
        healthRes,
        exprOk: exprHttp.ok,
        callOk: callHttp.ok,
        textOk: textHttp.ok,
        badStatus: badHttp.status,
        unknownStatus: unknownHttp.status,
        batchOk: batchHttp.ok,
      })
    );

    const stopUiRes = await cdp.eval(`(async () => {
      const hostInput = document.getElementById('pg-api-host');
      const toggleBtn = document.getElementById('pg-api-toggle-btn');
      toggleBtn.click();
      for (let i = 0; i < 30; i++) {
        const s = await window.desktop.apiServer.getStatus();
        if (!s.running) {
          return {
            status: s,
            btnText: toggleBtn.textContent.trim(),
            hostDisabled: hostInput.disabled,
          };
        }
        await new Promise(r => setTimeout(r, 50));
      }
      return { status: await window.desktop.apiServer.getStatus() };
    })()`);
    check(
      'Controls Stop API Endpoint Server button shuts down HTTP server cleanly',
      stopUiRes.status?.running === false &&
        stopUiRes.hostDisabled === false &&
        stopUiRes.btnText === 'Start API Endpoint Server',
      JSON.stringify(stopUiRes)
    );

    // Verify editable host value & invalid host validation
    const customHostPort = await getFreePort();
    const customHostRes = await cdp.eval(`(async () => {
      const hostInput = document.getElementById('pg-api-host');
      const portInput = document.getElementById('pg-api-port');
      const toggleBtn = document.getElementById('pg-api-toggle-btn');

      hostInput.value = 'invalid host/path';
      hostInput.dispatchEvent(new Event('input', { bubbles: true }));
      toggleBtn.click();
      await new Promise(r => setTimeout(r, 30));
      const invalidMsg = document.querySelector('.pg-api-message')?.textContent || '';
      const stillStopped = !(await window.desktop.apiServer.getStatus()).running;

      hostInput.value = '0.0.0.0';
      hostInput.dispatchEvent(new Event('input', { bubbles: true }));
      portInput.value = '${customHostPort}';
      portInput.dispatchEvent(new Event('input', { bubbles: true }));
      toggleBtn.click();
      for (let i = 0; i < 30; i++) {
        const s = await window.desktop.apiServer.getStatus();
        if (s.running) {
          return {
            invalidMsg,
            stillStopped,
            status: s,
            urlLabel: document.querySelector('.pg-api-url')?.textContent,
          };
        }
        await new Promise(r => setTimeout(r, 50));
      }
      return { invalidMsg, stillStopped, status: await window.desktop.apiServer.getStatus() };
    })()`);
    const customHealth = await fetch(`http://127.0.0.1:${customHostPort}/health`).then((r) => r.json());
    await cdp.eval(`window.desktop.apiServer.stop()`);
    check(
      'Editable API host validates input and binds custom host (0.0.0.0)',
      customHostRes.stillStopped === true &&
        customHostRes.invalidMsg.includes('Host') &&
        customHostRes.status?.running === true &&
        customHostRes.status?.host === '0.0.0.0' &&
        customHostRes.status?.url === `http://0.0.0.0:${customHostPort}` &&
        customHostRes.urlLabel === `http://0.0.0.0:${customHostPort}` &&
        customHealth.ok === true &&
        customHealth.host === '0.0.0.0',
      JSON.stringify({ customHostRes, customHealth })
    );

    // 6. Verify zero renderer exceptions/errors before shutdown
    check(
      'Zero uncaught renderer exceptions or console.error calls',
      cdp.exceptions.length === 0 && cdp.consoleErrors.length === 0,
      JSON.stringify({ exceptions: cdp.exceptions, consoleErrors: cdp.consoleErrors })
    );

    // 6. Clean application quit via desktop.quit()
    cdp.eval(`setTimeout(() => window.desktop.quit(), 40)`).catch(() => {});
    const exitRes = await Promise.race([
      exitPromise,
      wait(6000).then(() => ({ timeout: true })),
    ]);
    cdp.close();
    cdp = null;
    check(
      'Electron quits cleanly without leaving background processes',
      !exitRes.timeout && exitRes.code === 0,
      JSON.stringify(exitRes)
    );

    return { total: results.length, passed: results.length, failed: 0, results };
  } finally {
    cdp?.close();
    if (child.exitCode === null) {
      child.kill();
    }
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await runElectronTests();
  console.log(JSON.stringify(report, null, 2));
}
