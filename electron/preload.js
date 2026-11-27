const { contextBridge, ipcRenderer } = require('electron');

/**
 * Secure, minimal Electron preload bridge.
 * Exposes ONLY explicit desktop window controls over contextBridge without
 * leaking Node.js primitives or raw ipcRenderer methods to the renderer.
 */
contextBridge.exposeInMainWorld(
  'desktop',
  Object.freeze({
    isElectron: true,
    platform: process.platform,

    getState: () => ipcRenderer.invoke('desktop:get-state'),
    setAlwaysOnTop: (enabled) => ipcRenderer.invoke('desktop:set-always-on-top', Boolean(enabled)),
    setFullscreen: (enabled) => ipcRenderer.invoke('desktop:set-fullscreen', Boolean(enabled)),
    setControlsExpanded: (expanded) =>
      ipcRenderer.invoke('desktop:set-controls-expanded', Boolean(expanded)),
    setBounds: (bounds) => ipcRenderer.invoke('desktop:set-bounds', bounds),
    hide: () => ipcRenderer.invoke('desktop:hide'),
    show: () => ipcRenderer.invoke('desktop:show'),
    reload: () => ipcRenderer.invoke('desktop:reload'),
    quit: () => ipcRenderer.invoke('desktop:quit'),

    /**
     * Subscribe to Main-process desktop window state updates.
     * @param {(state: object) => void} callback
     * @returns {() => void} Unsubscribe handler
     */
    onStateChange: (callback) => {
      if (typeof callback !== 'function') {
        return () => {};
      }
      const listener = (_event, state) => {
        callback(state);
      };
      ipcRenderer.on('desktop:state-changed', listener);
      return () => {
        ipcRenderer.removeListener('desktop:state-changed', listener);
      };
    },

    apiServer: Object.freeze({
      getStatus: () => ipcRenderer.invoke('api-server:get-status'),
      start: (portOrOptions, host) => ipcRenderer.invoke('api-server:start', portOrOptions, host),
      stop: () => ipcRenderer.invoke('api-server:stop'),

      onStatusChange: (callback) => {
        if (typeof callback !== 'function') {
          return () => {};
        }
        const listener = (_event, status) => {
          callback(status);
        };
        ipcRenderer.on('api-server:status-changed', listener);
        return () => {
          ipcRenderer.removeListener('api-server:status-changed', listener);
        };
      },

      onExecuteRequest: (callback) => {
        if (typeof callback !== 'function') {
          return () => {};
        }
        const listener = (_event, request) => {
          callback(request);
        };
        ipcRenderer.on('api-server:execute', listener);
        return () => {
          ipcRenderer.removeListener('api-server:execute', listener);
        };
      },

      sendExecuteResult: (requestId, result) => {
        ipcRenderer.send('api-server:execute-result', { requestId, result });
      },
    }),
  })
);
