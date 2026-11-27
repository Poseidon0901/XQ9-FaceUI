import { createFace } from './core/Face.js';
import { createCommandDispatcher } from './api/commandDispatcher.js';
import { ControlPanel } from './playground/ControlPanel.js';
import { Console } from './playground/Console.js';

const CONTROLS_AUTO_HIDE_MS = 3000;

/**
 * Auto-hide a floating control element after `delayMs` when the cursor
 * is not on it, and reveal it immediately when the cursor points on it.
 * @param {HTMLElement | null} element
 * @param {number} [delayMs=3000]
 * @returns {() => void}
 */
function attachAutoHide(element, delayMs = CONTROLS_AUTO_HIDE_MS) {
  if (!element) return () => {};

  let timerId = null;
  let hovered = false;

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const show = () => {
    clearTimer();
    element.classList.remove('is-auto-hidden');
  };

  const scheduleHide = () => {
    clearTimer();
    if (hovered) return;
    timerId = setTimeout(() => {
      timerId = null;
      if (!hovered) {
        element.classList.add('is-auto-hidden');
      }
    }, delayMs);
  };

  const onEnter = () => {
    hovered = true;
    show();
  };

  const onLeave = () => {
    hovered = false;
    scheduleHide();
  };

  const onFocusIn = () => {
    show();
  };

  const onFocusOut = (e) => {
    if (!element.contains(e.relatedTarget) && !hovered) {
      scheduleHide();
    }
  };

  element.addEventListener('pointerenter', onEnter);
  element.addEventListener('pointerleave', onLeave);
  element.addEventListener('focusin', onFocusIn);
  element.addEventListener('focusout', onFocusOut);

  scheduleHide();

  return () => {
    clearTimer();
    element.removeEventListener('pointerenter', onEnter);
    element.removeEventListener('pointerleave', onLeave);
    element.removeEventListener('focusin', onFocusIn);
    element.removeEventListener('focusout', onFocusOut);
  };
}

function setupDesktopIntegration(shellEl) {
  const desktop = globalThis.desktop;
  if (!desktop || !desktop.isElectron) return () => {};

  document.documentElement.classList.add('is-electron-desktop');
  shellEl?.classList.add('is-panel-collapsed');

  const barEl = document.getElementById('desktop-controls');
  const pinBtn = document.getElementById('desktop-pin-btn');
  const fullscreenBtn = document.getElementById('desktop-fullscreen-btn');
  const panelBtn = document.getElementById('desktop-panel-btn');
  const hideBtn = document.getElementById('desktop-hide-btn');
  const quitBtn = document.getElementById('desktop-quit-btn');

  if (barEl) {
    barEl.hidden = false;
  }

  let currentState = {
    alwaysOnTop: true,
    controlsExpanded: false,
    fullscreen: false,
    focused: true,
  };

  const applyDesktopState = (state) => {
    if (!state) return;
    currentState = state;

    const expanded = Boolean(state.controlsExpanded);
    const fullscreen = Boolean(state.fullscreen);

    shellEl?.classList.toggle('is-panel-collapsed', !expanded);
    shellEl?.classList.toggle('is-controls-open', expanded);
    document.documentElement.classList.toggle('is-fullscreen', fullscreen);
    document.documentElement.classList.toggle('is-window-focused', Boolean(state.focused));

    if (pinBtn) {
      pinBtn.classList.toggle('is-active', Boolean(state.alwaysOnTop));
      pinBtn.setAttribute('aria-pressed', String(Boolean(state.alwaysOnTop)));
    }
    if (fullscreenBtn) {
      fullscreenBtn.classList.toggle('is-active', fullscreen);
      fullscreenBtn.setAttribute('aria-pressed', String(fullscreen));
      fullscreenBtn.textContent = fullscreen ? 'Exit' : 'Full';
    }
    if (panelBtn) {
      panelBtn.classList.toggle('is-active', expanded);
      panelBtn.setAttribute('aria-pressed', String(expanded));
      panelBtn.textContent = expanded ? 'Avatar' : 'Controls';
    }
  };

  pinBtn?.addEventListener('click', () => {
    desktop.setAlwaysOnTop(!currentState.alwaysOnTop);
  });

  fullscreenBtn?.addEventListener('click', () => {
    desktop.setFullscreen(!currentState.fullscreen);
  });

  panelBtn?.addEventListener('click', () => {
    desktop.setControlsExpanded(!currentState.controlsExpanded);
  });

  hideBtn?.addEventListener('click', () => {
    desktop.hide();
  });

  quitBtn?.addEventListener('click', () => {
    desktop.quit();
  });

  const onKeyDown = (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      desktop.setFullscreen(!currentState.fullscreen);
    } else if (e.key === 'Escape' && currentState.fullscreen) {
      e.preventDefault();
      desktop.setFullscreen(false);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  const cleanupAutoHide = attachAutoHide(barEl, CONTROLS_AUTO_HIDE_MS);
  const cleanupResizeHandles = attachResizeHandles(shellEl, desktop, () => currentState.fullscreen);

  desktop.getState().then(applyDesktopState).catch(() => {});
  const unsubscribe = desktop.onStateChange(applyDesktopState);

  return () => {
    cleanupAutoHide();
    cleanupResizeHandles();
    window.removeEventListener('keydown', onKeyDown);
    unsubscribe();
  };
}

/**
 * Attach invisible edge/corner resize grips in Electron mode so resizing works
 * smoothly with `thickFrame: false` (preventing Windows DWM default border flashes).
 */
function attachResizeHandles(shellEl, desktop, isFullscreenFn) {
  if (!shellEl) return () => {};

  const directions = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  const nodes = [];
  let activeDrag = null;
  let pendingBounds = null;
  let rafId = null;

  const flushBounds = () => {
    rafId = null;
    if (pendingBounds) {
      desktop.setBounds(pendingBounds);
      pendingBounds = null;
    }
  };

  for (const dir of directions) {
    const handle = document.createElement('div');
    handle.className = `pg-resize-handle pg-resize-${dir}`;
    handle.dataset.dir = dir;

    const onPointerDown = (e) => {
      if (e.button !== 0 || isFullscreenFn()) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      activeDrag = {
        dir,
        startX: e.screenX,
        startY: e.screenY,
        bounds: {
          x: window.screenX,
          y: window.screenY,
          width: window.outerWidth,
          height: window.outerHeight,
        },
      };
    };

    const onPointerMove = (e) => {
      if (!activeDrag || activeDrag.dir !== dir) return;
      const dx = e.screenX - activeDrag.startX;
      const dy = e.screenY - activeDrag.startY;
      const b = activeDrag.bounds;
      const minW = 240;
      const minH = 200;

      let { x, y, width, height } = b;
      if (dir.includes('e')) width = Math.max(minW, b.width + dx);
      if (dir.includes('s')) height = Math.max(minH, b.height + dy);
      if (dir.includes('w')) {
        const nextW = Math.max(minW, b.width - dx);
        x = b.x + (b.width - nextW);
        width = nextW;
      }
      if (dir.includes('n')) {
        const nextH = Math.max(minH, b.height - dy);
        y = b.y + (b.height - nextH);
        height = nextH;
      }

      pendingBounds = { x, y, width, height };
      if (rafId === null) {
        rafId = requestAnimationFrame(flushBounds);
      }
    };

    const onPointerUp = (e) => {
      if (!activeDrag || activeDrag.dir !== dir) return;
      activeDrag = null;
      if (handle.hasPointerCapture(e.pointerId)) {
        handle.releasePointerCapture(e.pointerId);
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        flushBounds();
      }
    };

    handle.addEventListener('pointerdown', onPointerDown);
    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', onPointerUp);
    handle.addEventListener('pointercancel', onPointerUp);

    shellEl.appendChild(handle);
    nodes.push({ handle, onPointerDown, onPointerMove, onPointerUp });
  }

  return () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    for (const { handle, onPointerDown, onPointerMove, onPointerUp } of nodes) {
      handle.removeEventListener('pointerdown', onPointerDown);
      handle.removeEventListener('pointermove', onPointerMove);
      handle.removeEventListener('pointerup', onPointerUp);
      handle.removeEventListener('pointercancel', onPointerUp);
      handle.remove();
    }
  };
}

function bootstrap() {
  const stageEl = document.getElementById('face-mount');
  const controlsEl = document.getElementById('playground-controls');
  const consoleEl = document.getElementById('playground-console');
  const shellEl = document.getElementById('playground-shell');
  const toggleBtn = document.getElementById('panel-toggle');

  if (!stageEl) return;

  // Instantiate the standalone Neon Face Engine using its public API
  const face = createFace(stageEl, {
    color: '#ffffff',
    glowIntensity: 0.82,
    glowRadius: 18,
    scale: 1.0,
    expression: 'neutral',
    idle: true,
  });

  // Expose globally so both the built-in Console and browser DevTools can drive `face`
  globalThis.face = face;

  const dispatcher = createCommandDispatcher(face);
  const cleanupApiBridge = globalThis.desktop?.apiServer?.onExecuteRequest
    ? globalThis.desktop.apiServer.onExecuteRequest(async (req) => {
        try {
          const response = await dispatcher.handleRequest(req);
          globalThis.desktop.apiServer.sendExecuteResult(req.requestId, response);
        } catch (err) {
          globalThis.desktop.apiServer.sendExecuteResult(req.requestId, {
            statusCode: 500,
            body: { ok: false, error: err?.message || String(err) },
          });
        }
      })
    : () => {};

  const cleanupDesktop = setupDesktopIntegration(shellEl);
  const cleanupToggleAutoHide = !globalThis.desktop?.isElectron
    ? attachAutoHide(toggleBtn, CONTROLS_AUTO_HIDE_MS)
    : () => {};

  let panel = null;
  let repl = null;

  if (controlsEl) {
    panel = new ControlPanel(controlsEl, face);
  }
  if (consoleEl) {
    repl = new Console(consoleEl, face);
  }

  if (toggleBtn && shellEl) {
    toggleBtn.addEventListener('click', () => {
      const collapsed = shellEl.classList.toggle('is-panel-collapsed');
      toggleBtn.textContent = collapsed ? 'Controls' : 'Hide';
      toggleBtn.setAttribute('aria-expanded', String(!collapsed));
    });
  }

  // Clean up cleanly on page unload
  window.addEventListener('beforeunload', () => {
    cleanupApiBridge();
    cleanupDesktop();
    cleanupToggleAutoHide();
    panel?.destroy();
    repl?.destroy();
    face.destroy();
  });
}

bootstrap();
