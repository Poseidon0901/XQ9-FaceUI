const { Tray, Menu, nativeImage } = require('electron');

/**
 * Manages the Windows system tray icon and dynamic context menu.
 */
class TrayManager {
  /**
   * @param {object} config
   * @param {string} config.iconPath
   * @param {import('./windowManager.js').WindowManager} config.windowManager
   * @param {() => void} config.onQuit
   */
  constructor({ iconPath, windowManager, onQuit }) {
    this.iconPath = iconPath;
    this.windowManager = windowManager;
    this.onQuit = onQuit;
    /** @type {Tray | null} */
    this.tray = null;
  }

  create() {
    if (this.tray) return this.tray;

    const image = nativeImage.createFromPath(this.iconPath);
    this.tray = new Tray(image);
    this.tray.setToolTip('CatFace UI');

    this.tray.on('click', () => {
      this.windowManager.toggleVisibility();
    });

    this.updateMenu();
    return this.tray;
  }

  updateMenu() {
    if (!this.tray || this.tray.isDestroyed()) return;

    const visible = this.windowManager.isVisible();
    const alwaysOnTop = this.windowManager.isAlwaysOnTop();
    const controlsExpanded = this.windowManager.isControlsExpanded();
    const fullscreen = this.windowManager.isFullscreen();

    const menu = Menu.buildFromTemplate([
      {
        label: visible ? 'Hide Avatar' : 'Show Avatar',
        click: () => {
          this.windowManager.toggleVisibility();
        },
      },
      {
        label: 'Always on Top',
        type: 'checkbox',
        checked: alwaysOnTop,
        click: (menuItem) => {
          this.windowManager.setAlwaysOnTop(menuItem.checked);
        },
      },
      {
        label: 'Fullscreen',
        type: 'checkbox',
        checked: fullscreen,
        click: (menuItem) => {
          this.windowManager.setFullscreen(menuItem.checked);
        },
      },
      {
        label: controlsExpanded ? 'Compact Avatar Mode' : 'Open Playground Controls',
        click: () => {
          if (!this.windowManager.isVisible()) {
            this.windowManager.show();
          }
          this.windowManager.setControlsExpanded(!controlsExpanded);
        },
      },
      { type: 'separator' },
      {
        label: 'Reload Window',
        click: () => {
          this.windowManager.reload();
        },
      },
      { type: 'separator' },
      {
        label: 'Quit Application',
        click: () => {
          this.onQuit();
        },
      },
    ]);

    this.tray.setContextMenu(menu);
  }

  destroy() {
    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.destroy();
    }
    this.tray = null;
  }
}

module.exports = { TrayManager };
