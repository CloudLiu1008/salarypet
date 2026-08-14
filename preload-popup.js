// preload-popup.js - Popup window preload script
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('salaryAPI', {
  getSettings: () => ipcRenderer.invoke('get-settings'),
  onSettingsUpdated: (callback) => ipcRenderer.on('settings-updated', (_, settings) => callback(settings)),
  closePopup: () => ipcRenderer.send('close-popup'),
  expandFromIcon: () => ipcRenderer.send('expand-from-icon'),
  collapseToIcon: () => ipcRenderer.send('collapse-to-icon'),
  onModeChanged: (callback) => ipcRenderer.on('mode-changed', (_, mode) => callback(mode)),
  iconDragStart: () => ipcRenderer.send('icon-drag-start'),
  iconDragMove: () => ipcRenderer.send('icon-drag-move'),
  iconDragEnd: (wasDragged) => ipcRenderer.send('icon-drag-end', Boolean(wasDragged)),
});
