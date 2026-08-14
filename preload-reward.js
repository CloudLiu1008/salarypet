// preload-reward.js - Reward window preload script
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rewardAPI', {
  getRewardImagePath: () => ipcRenderer.invoke('get-reward-image-path'),
});
