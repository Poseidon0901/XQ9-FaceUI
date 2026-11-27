const path = require('path');
const { app, ipcMain } = require('electron');
const { WindowManager } = require('./windowManager.js');
const { TrayManager } = require('./trayManager.js');
const { ApiServer } = require('./apiServer.js');

const devMode = process.argv.includes('--dev');
const allowMultiInstance = process.argv.includes('--allow-multi-instance');

const ENTRY_HTML = path.join(__dirname, '..', 'index.html');
const PRELOAD_JS = path.join(__dirname, 'preload.js');
const APP_ICON = path.join(__dirname, 'assets', 'icon.png');
const TRAY_ICON = path.join(__dirname, 'assets', 'tray-icon.png');
const API_SCHEMA_PATH = path.join(__dirname, '..', 'src', 'api', 'faceApiSchema.json');
const API_EXECUTE_TIMEOUT_MS = 70000;

let windowManager = null;
let trayManager = null;
let apiServer = null;
let isQuitting = false;
let nextApiRequestId = 1;
const pendingApiRequests = new Map();

function isValidSender(event) {
  if (!windowManager || !windowManager.window || windowManager.window.isDestroyed()) {
    return false;
  }
  return event.sender === windowManager.window.webContents;
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-state', (event) => {
    if (!isValidSender(event)) return null;
    return {
      ...windowManager.getState(),
      trayActive: Boolean(trayManager?.tray && !trayManager.tray.isDestroyed()),
    };
  });

  ipcMain.handle('desktop:set-always-on-top', (event, enabled) => {
    if (!isValidSender(event)) return null;
    if (typeof enabled !== 'boolean') {
      throw new TypeError('Expected boolean for desktop:set-always-on-top');
    }
    return windowManager.setAlwaysOnTop(enabled);
  });

  ipcMain.handle('desktop:set-fullscreen', (event, enabled) => {
    if (!isValidSender(event)) return null;
    if (typeof enabled !== 'boolean') {
      throw new TypeError('Expected boolean for desktop:set-fullscreen');
    }
    return windowManager.setFullscreen(enabled);
  });

  ipcMain.handle('desktop:set-controls-expanded', (event, expanded) => {
    if (!isValidSender(event)) return null;
    if (typeof expanded !== 'boolean') {
      throw new TypeError('Expected boolean for desktop:set-controls-expanded');
    }
    return windowManager.setControlsExpanded(expanded);
  });

  ipcMain.handle('desktop:set-bounds', (event, bounds) => {
    if (!isValidSender(event)) return null;
    if (!bounds || typeof bounds !== 'object') {
      throw new TypeError('Expected bounds object for desktop:set-bounds');
    }
    const clean = {};
    for (const key of ['x', 'y', 'width', 'height']) {
      if (bounds[key] !== undefined) {
        if (typeof bounds[key] !== 'number' || !Number.isFinite(bounds[key])) {
          throw new TypeError(`Expected finite number for bounds.${key}`);
        }
        clean[key] = bounds[key];
      }
    }
    return windowManager.setWindowBounds(clean);
  });

  ipcMain.handle('desktop:hide', (event) => {
    if (!isValidSender(event)) return false;
    windowManager.hide();
    return true;
  });

  ipcMain.handle('desktop:show', (event) => {
    if (!isValidSender(event)) return false;
    windowManager.show();
    return true;
  });

  ipcMain.handle('desktop:reload', (event) => {
    if (!isValidSender(event)) return false;
    windowManager.reload();
    return true;
  });

  ipcMain.handle('desktop:quit', (event) => {
    if (!isValidSender(event)) return false;
    quitApplication();
    return true;
  });

  ipcMain.handle('api-server:get-status', (event) => {
    if (!isValidSender(event)) return null;
    return apiServer?.getStatus() || null;
  });

  ipcMain.handle('api-server:start', (event, portOrOptions, host) => {
    if (!isValidSender(event)) return null;
    if (portOrOptions && typeof portOrOptions === 'object' && !Array.isArray(portOrOptions)) {
      const { port, host: optHost } = portOrOptions;
      if (port !== undefined && port !== null && typeof port !== 'number' && typeof port !== 'string') {
        throw new TypeError('Expected port number or string for api-server:start');
      }
      if (optHost !== undefined && optHost !== null && typeof optHost !== 'string') {
        throw new TypeError('Expected host string for api-server:start');
      }
      return apiServer.start({ port, host: optHost });
    }
    if (
      portOrOptions !== undefined &&
      portOrOptions !== null &&
      typeof portOrOptions !== 'number' &&
      typeof portOrOptions !== 'string'
    ) {
      throw new TypeError('Expected port number, string, or options object for api-server:start');
    }
    if (host !== undefined && host !== null && typeof host !== 'string') {
      throw new TypeError('Expected host string for api-server:start');
    }
    return apiServer.start(portOrOptions, host);
  });

  ipcMain.handle('api-server:stop', (event) => {
    if (!isValidSender(event)) return null;
    return apiServer.stop();
  });

  ipcMain.on('api-server:execute-result', (event, payload) => {
    if (!isValidSender(event)) return;
    if (!payload || typeof payload !== 'object') return;
    const pending = pendingApiRequests.get(payload.requestId);
    if (!pending) return;

    clearTimeout(pending.timer);
    pendingApiRequests.delete(payload.requestId);
    pending.resolve(
      payload.result && typeof payload.result === 'object'
        ? payload.result
        : { statusCode: 500, body: { ok: false, error: 'Invalid renderer response.' } }
    );
  });
}

function failAllPendingApiRequests(reason) {
  for (const [reqId, pending] of pendingApiRequests.entries()) {
    clearTimeout(pending.timer);
    pendingApiRequests.delete(reqId);
    pending.resolve({
      statusCode: 503,
      body: { ok: false, error: reason },
    });
  }
}

function executeInRenderer(requestPayload) {
  const win = windowManager?.window;
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
    return Promise.resolve({
      statusCode: 503,
      body: { ok: false, error: 'Face window is not available.' },
    });
  }

  const requestId = nextApiRequestId++;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingApiRequests.delete(requestId);
      resolve({
        statusCode: 504,
        body: { ok: false, error: 'Timed out waiting for Face engine execution.' },
      });
    }, API_EXECUTE_TIMEOUT_MS);

    pendingApiRequests.set(requestId, { resolve, timer });
    try {
      win.webContents.send('api-server:execute', {
        requestId,
        ...requestPayload,
      });
    } catch (err) {
      clearTimeout(timer);
      pendingApiRequests.delete(requestId);
      resolve({
        statusCode: 503,
        body: { ok: false, error: err?.message || 'Failed to dispatch to Face renderer.' },
      });
    }
  });
}

function quitApplication() {
  if (isQuitting) return;
  isQuitting = true;
  failAllPendingApiRequests('Application is shutting down.');
  apiServer?.stop().catch(() => {});
  trayManager?.destroy();
  windowManager?.destroy();
  app.quit();
}

function bootstrap() {
  if (!allowMultiInstance) {
    const gotLock = app.requestSingleInstanceLock();
    if (!gotLock) {
      app.quit();
      return;
    }

    app.on('second-instance', () => {
      windowManager?.show();
    });
  }

  app.whenReady().then(() => {
    windowManager = new WindowManager({
      entryHtmlPath: ENTRY_HTML,
      preloadPath: PRELOAD_JS,
      iconPath: APP_ICON,
      devMode,
      onStateChange: () => {
        trayManager?.updateMenu();
      },
    });

    trayManager = new TrayManager({
      iconPath: TRAY_ICON,
      windowManager,
      onQuit: quitApplication,
    });

    apiServer = new ApiServer({
      schemaPath: API_SCHEMA_PATH,
      onExecute: executeInRenderer,
      onStatusChange: (status) => {
        const win = windowManager?.window;
        if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
          win.webContents.send('api-server:status-changed', status);
        }
      },
    });

    registerIpcHandlers();
    const win = windowManager.createWindow();
    win.webContents.on('did-start-loading', () => {
      failAllPendingApiRequests('Face renderer reloaded.');
    });
    win.webContents.on('render-process-gone', () => {
      failAllPendingApiRequests('Face renderer process terminated.');
    });
    win.on('closed', () => {
      failAllPendingApiRequests('Face window closed.');
    });
    trayManager.create();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    failAllPendingApiRequests('Application is quitting.');
    apiServer?.stop().catch(() => {});
    trayManager?.destroy();
  });

  app.on('window-all-closed', () => {
    quitApplication();
  });
}

bootstrap();
