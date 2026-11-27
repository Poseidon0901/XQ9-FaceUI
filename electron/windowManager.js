const path = require('path');
const { BrowserWindow, screen } = require('electron');

const DEFAULT_AVATAR_BOUNDS = Object.freeze({ width: 420, height: 340 });
const DEFAULT_CONTROLS_SIZE = Object.freeze({ width: 980, height: 680 });
const WINDOW_CORNER_RADIUS = 22;

const GWL_STYLE = -16;
const WS_CAPTION = 0x00c00000;
const WS_THICKFRAME = 0x00040000;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOZORDER = 0x0004;
const SWP_FRAMECHANGED = 0x0020;

let cachedWin32Api = null;
let win32LoadAttempted = false;
const configuredFrameWindows = new WeakSet();
const activeShapeUpdates = new WeakSet();
const lastWindowScales = new WeakMap();

/**
 * Lazily load Windows user32/gdi32 bindings via koffi.
 * @returns {object | null}
 */
function getWin32Api() {
  if (process.platform !== 'win32') return null;
  if (win32LoadAttempted) return cachedWin32Api;
  win32LoadAttempted = true;

  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const gdi32 = koffi.load('gdi32.dll');
    const useLongPtr = process.arch !== 'ia32';

    cachedWin32Api = {
      GetWindowLongPtrW: user32.func(
        useLongPtr
          ? 'intptr_t __stdcall GetWindowLongPtrW(uintptr_t hWnd, int nIndex)'
          : 'long __stdcall GetWindowLongW(uintptr_t hWnd, int nIndex)'
      ),
      SetWindowLongPtrW: user32.func(
        useLongPtr
          ? 'intptr_t __stdcall SetWindowLongPtrW(uintptr_t hWnd, int nIndex, intptr_t dwNewLong)'
          : 'long __stdcall SetWindowLongW(uintptr_t hWnd, int nIndex, long dwNewLong)'
      ),
      SetWindowPos: user32.func(
        'bool __stdcall SetWindowPos(uintptr_t hWnd, uintptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)'
      ),
      SetWindowRgn: user32.func(
        'int __stdcall SetWindowRgn(uintptr_t hWnd, void* hRgn, bool bRedraw)'
      ),
      CreateRoundRectRgn: gdi32.func(
        'void* __stdcall CreateRoundRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect, int nWidthEllipse, int nHeightEllipse)'
      ),
      DeleteObject: gdi32.func('bool __stdcall DeleteObject(void* hObject)'),
    };
  } catch (err) {
    console.warn('[WindowManager] Failed to initialize Win32 koffi bindings:', err?.message || err);
    cachedWin32Api = null;
  }

  return cachedWin32Api;
}

/**
 * Extract native HWND integer handle from an Electron BrowserWindow.
 * @param {BrowserWindow} win
 * @returns {bigint | number}
 */
function getNativeHwnd(win) {
  const buf = win.getNativeWindowHandle();
  if (!Buffer.isBuffer(buf) || buf.length < 4) return 0;
  return buf.length >= 8 ? buf.readBigUInt64LE(0) : buf.readUInt32LE(0);
}

/**
 * Strip Windows native caption/thickframe styles (preventing white blur borders)
 * and apply a physical DPI-scaled GDI rounded-rectangle window region.
 * Pass `radius <= 0` or `null` to restore a full rectangular region (e.g. fullscreen).
 * @param {BrowserWindow} win
 * @param {number | null} [radius=WINDOW_CORNER_RADIUS]
 * @returns {boolean}
 */
function applyNativeWindowShape(win, radius = WINDOW_CORNER_RADIUS) {
  if (process.platform !== 'win32' || !win || win.isDestroyed()) {
    return false;
  }
  if (activeShapeUpdates.has(win)) {
    return true;
  }

  const api = getWin32Api();
  if (!api) return false;

  const hwnd = getNativeHwnd(win);
  if (!hwnd) return false;

  activeShapeUpdates.add(win);
  try {
    const styleMask = BigInt(WS_CAPTION | WS_THICKFRAME);
    const currentStyle = BigInt(api.GetWindowLongPtrW(hwnd, GWL_STYLE));
    const strippedStyle = currentStyle & ~styleMask;

    if (strippedStyle !== currentStyle || !configuredFrameWindows.has(win)) {
      configuredFrameWindows.add(win);
      api.SetWindowLongPtrW(hwnd, GWL_STYLE, strippedStyle);
      api.SetWindowPos(
        hwnd,
        0,
        0,
        0,
        0,
        0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_FRAMECHANGED
      );
    }

    if (radius === null || radius <= 0) {
      api.SetWindowRgn(hwnd, null, true);
      return true;
    }

    const bounds = win.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const scale = display?.scaleFactor || 1;
    lastWindowScales.set(win, scale);

    const physW = Math.max(1, Math.round(bounds.width * scale));
    const physH = Math.max(1, Math.round(bounds.height * scale));
    const ellipseDiameter = Math.max(0, Math.round(radius * 2 * scale));

    const hRgn = api.CreateRoundRectRgn(0, 0, physW + 1, physH + 1, ellipseDiameter, ellipseDiameter);
    if (!hRgn) return false;

    const applied = api.SetWindowRgn(hwnd, hRgn, true);
    if (!applied) {
      // Only delete hRgn on failure; on success Windows owns the region handle.
      api.DeleteObject(hRgn);
      return false;
    }

    return true;
  } finally {
    activeShapeUpdates.delete(win);
  }
}

/**
 * Manages the floating frameless transparent Electron avatar window,
 * display-clamped resize transitions, and security policies.
 */
class WindowManager {
  /**
   * @param {object} options
   * @param {string} options.entryHtmlPath
   * @param {string} options.preloadPath
   * @param {string} options.iconPath
   * @param {boolean} [options.devMode=false]
   * @param {() => void} [options.onStateChange]
   */
  constructor({ entryHtmlPath, preloadPath, iconPath, devMode = false, onStateChange }) {
    this.entryHtmlPath = entryHtmlPath;
    this.preloadPath = preloadPath;
    this.iconPath = iconPath;
    this.devMode = Boolean(devMode);
    this.onStateChange = onStateChange;

    /** @type {BrowserWindow | null} */
    this.window = null;
    this._alwaysOnTop = true;
    this._controlsExpanded = false;
    this._fullscreen = false;
    this._focused = false;
    this._avatarBounds = { ...DEFAULT_AVATAR_BOUNDS };
    this._preFullscreenBounds = null;
    this._deferredShapePending = false;
  }

  /**
   * Create and configure the frameless transparent floating avatar window.
   * @returns {BrowserWindow}
   */
  createWindow() {
    if (this.window && !this.window.isDestroyed()) {
      return this.window;
    }

    const workArea = screen.getPrimaryDisplay().workArea;
    const initX = Math.round(workArea.x + (workArea.width - this._avatarBounds.width) * 0.5);
    const initY = Math.round(workArea.y + (workArea.height - this._avatarBounds.height) * 0.42);

    const win = new BrowserWindow({
      width: this._avatarBounds.width,
      height: this._avatarBounds.height,
      x: initX,
      y: initY,
      minWidth: 240,
      minHeight: 200,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      thickFrame: false,
      roundedCorners: false,
      autoHideMenuBar: true,
      alwaysOnTop: this._alwaysOnTop,
      // Disable OS non-client resize frame so Windows never repaints a title bar on blur;
      // edge/corner resizing is handled cleanly via custom resize handles + setBounds.
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: true,
      show: false,
      icon: this.iconPath,
      title: 'CatFace UI',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        spellcheck: false,
      },
    });

    win.removeMenu();
    win.setMenu(null);

    if (this._alwaysOnTop) {
      win.setAlwaysOnTop(true, 'floating');
    }

    this._applyNavigationSecurity(win);
    this._bindWindowEvents(win);

    win.loadFile(this.entryHtmlPath);

    if (this.devMode) {
      win.webContents.openDevTools({ mode: 'detach' });
    }

    this.window = win;
    return win;
  }

  _applyNavigationSecurity(win) {
    const allowedFileUrl = `file://${path.resolve(this.entryHtmlPath).replace(/\\/g, '/')}`.toLowerCase();

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    win.webContents.on('will-navigate', (event, targetUrl) => {
      const normalized = String(targetUrl).replace(/\\/g, '/').toLowerCase();
      if (!normalized.startsWith(allowedFileUrl)) {
        event.preventDefault();
      }
    });
  }

  _syncNativeWindowShape() {
    const win = this.window;
    if (!win || win.isDestroyed()) return false;
    const isFullscreen = this._fullscreen || win.isFullScreen();
    return applyNativeWindowShape(win, isFullscreen ? 0 : WINDOW_CORNER_RADIUS);
  }

  _scheduleNativeWindowShapeSync() {
    if (this._deferredShapePending) return;
    this._deferredShapePending = true;
    setImmediate(() => {
      this._deferredShapePending = false;
      this._syncNativeWindowShape();
    });
  }

  _bindWindowEvents(win) {
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        applyNativeWindowShape(
          win,
          this._fullscreen || win.isFullScreen() ? 0 : WINDOW_CORNER_RADIUS
        );
        win.show();
        // Re-apply after Chromium's Show() finishes so ResetWindowRegion does not clear the shape
        this._syncNativeWindowShape();
        this._scheduleNativeWindowShapeSync();
        this._notifyState();
      }
    });

    win.on('system-context-menu', (event) => {
      event.preventDefault();
    });

    win.on('show', () => {
      this._syncNativeWindowShape();
      this._scheduleNativeWindowShapeSync();
      this._notifyState();
    });
    win.on('hide', () => this._notifyState());
    win.on('focus', () => {
      this._focused = true;
      this._notifyState();
    });
    win.on('blur', () => {
      this._focused = false;
      this._syncNativeWindowShape();
      this._notifyState();
    });
    win.on('always-on-top-changed', (_event, isOnTop) => {
      if (!this._fullscreen) {
        this._alwaysOnTop = Boolean(isOnTop);
        this._notifyState();
      }
    });

    win.on('resize', () => {
      if (!win.isDestroyed()) {
        if (!this._controlsExpanded && !this._fullscreen) {
          const b = win.getBounds();
          this._avatarBounds = { width: b.width, height: b.height };
        }
        this._syncNativeWindowShape();
        this._scheduleNativeWindowShapeSync();
      }
    });

    win.on('move', () => {
      if (!win.isDestroyed() && !this._fullscreen && !win.isFullScreen()) {
        const scale = screen.getDisplayMatching(win.getBounds())?.scaleFactor || 1;
        if (lastWindowScales.get(win) !== scale) {
          this._syncNativeWindowShape();
        }
      }
    });

    win.on('enter-full-screen', () => {
      if (!win.isDestroyed()) {
        applyNativeWindowShape(win, 0);
      }
    });

    win.on('leave-full-screen', () => {
      this._syncNativeWindowShape();
      this._scheduleNativeWindowShapeSync();
    });

    win.on('closed', () => {
      this.window = null;
    });
  }

  getState() {
    const win = this.window;
    const valid = Boolean(win && !win.isDestroyed());
    return {
      visible: valid ? win.isVisible() : false,
      alwaysOnTop: this._alwaysOnTop,
      controlsExpanded: this._controlsExpanded,
      fullscreen: this._fullscreen,
      focused: valid ? win.isFocused() : false,
      bounds: valid ? win.getBounds() : { ...this._avatarBounds, x: 0, y: 0 },
    };
  }

  isVisible() {
    return Boolean(this.window && !this.window.isDestroyed() && this.window.isVisible());
  }

  isAlwaysOnTop() {
    return this._alwaysOnTop;
  }

  isControlsExpanded() {
    return this._controlsExpanded;
  }

  isFullscreen() {
    return this._fullscreen;
  }

  setFullscreen(enabled) {
    const next = Boolean(enabled);
    if (next === this._fullscreen) return this._fullscreen;

    const win = this.window;
    if (!win || win.isDestroyed()) {
      this._fullscreen = next;
      return this._fullscreen;
    }

    if (!win.isVisible()) {
      win.show();
    }

    if (next) {
      const current = win.getBounds();
      this._preFullscreenBounds = current;
      this._fullscreen = true;
      const displayBounds = screen.getDisplayMatching(current).bounds;
      win.setBounds(displayBounds);
      // Elevate above taskbar cleanly while fullscreen
      win.setAlwaysOnTop(true, 'screen-saver');
      applyNativeWindowShape(win, 0);
    } else {
      this._fullscreen = false;
      const restore = this._preFullscreenBounds || {
        ...DEFAULT_AVATAR_BOUNDS,
        x: 100,
        y: 100,
      };
      this._preFullscreenBounds = null;
      win.setBounds(restore);
      win.setAlwaysOnTop(this._alwaysOnTop, this._alwaysOnTop ? 'floating' : 'normal');
      applyNativeWindowShape(win, WINDOW_CORNER_RADIUS);
    }

    this._notifyState();
    return this._fullscreen;
  }

  toggleFullscreen() {
    return this.setFullscreen(!this.isFullscreen());
  }

  show() {
    if (!this.window || this.window.isDestroyed()) {
      this.createWindow();
      return;
    }
    if (this.window.isMinimized()) {
      this.window.restore();
    }
    this.window.show();
    this.window.focus();
    this._notifyState();
  }

  hide() {
    if (!this.window || this.window.isDestroyed()) return;
    this.window.hide();
    this._notifyState();
  }

  toggleVisibility() {
    if (this.isVisible()) {
      this.hide();
    } else {
      this.show();
    }
  }

  setAlwaysOnTop(enabled) {
    this._alwaysOnTop = Boolean(enabled);
    if (this.window && !this.window.isDestroyed() && !this._fullscreen) {
      this.window.setAlwaysOnTop(this._alwaysOnTop, this._alwaysOnTop ? 'floating' : 'normal');
    }
    this._notifyState();
    return this._alwaysOnTop;
  }

  setControlsExpanded(expanded) {
    const next = Boolean(expanded);
    if (next === this._controlsExpanded) return this.getState();

    const win = this.window;
    // Set _controlsExpanded BEFORE setBounds so synchronous resize events don't overwrite _avatarBounds
    this._controlsExpanded = next;

    if (win && !win.isDestroyed() && !this._fullscreen) {
      const current = win.getBounds();
      const display = screen.getDisplayMatching(current).workArea;

      if (next) {
        this._avatarBounds = { width: current.width, height: current.height };
        const targetW = Math.min(display.width - 40, Math.max(current.width, DEFAULT_CONTROLS_SIZE.width));
        const targetH = Math.min(display.height - 40, Math.max(current.height, DEFAULT_CONTROLS_SIZE.height));
        const targetX = Math.max(
          display.x,
          Math.min(display.x + display.width - targetW, current.x - Math.round((targetW - current.width) * 0.35))
        );
        const targetY = Math.max(
          display.y,
          Math.min(display.y + display.height - targetH, current.y - Math.round((targetH - current.height) * 0.25))
        );
        win.setBounds({ x: targetX, y: targetY, width: targetW, height: targetH });
      } else {
        const targetW = Math.max(240, this._avatarBounds.width);
        const targetH = Math.max(200, this._avatarBounds.height);
        const targetX = Math.max(
          display.x,
          Math.min(display.x + display.width - targetW, current.x + Math.round((current.width - targetW) * 0.35))
        );
        const targetY = Math.max(
          display.y,
          Math.min(display.y + display.height - targetH, current.y + Math.round((current.height - targetH) * 0.25))
        );
        win.setBounds({ x: targetX, y: targetY, width: targetW, height: targetH });
      }
      this._syncNativeWindowShape();
    }

    this._notifyState();
    return this.getState();
  }

  reload() {
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.reloadIgnoringCache();
    }
  }

  setWindowBounds(nextBounds) {
    if (!this.window || this.window.isDestroyed() || this._fullscreen) {
      return this.getState().bounds;
    }
    const cur = this.window.getBounds();
    const width = Math.max(240, Math.round(nextBounds.width ?? cur.width));
    const height = Math.max(200, Math.round(nextBounds.height ?? cur.height));
    const x = Math.round(nextBounds.x ?? cur.x);
    const y = Math.round(nextBounds.y ?? cur.y);
    this.window.setBounds({ x, y, width, height });
    this._syncNativeWindowShape();
    if (!this._controlsExpanded) {
      this._avatarBounds = { width, height };
    }
    return this.window.getBounds();
  }

  _notifyState() {
    const state = this.getState();
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send('desktop:state-changed', state);
    }
    if (typeof this.onStateChange === 'function') {
      this.onStateChange(state);
    }
  }

  destroy() {
    if (this.window && !this.window.isDestroyed()) {
      this.window.destroy();
    }
    this.window = null;
  }
}

module.exports = { WindowManager, applyNativeWindowShape, WINDOW_CORNER_RADIUS };
