const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('aria', {
  config: () => ipcRenderer.invoke('config'),
  chooseModel: () => ipcRenderer.invoke('choose-model'),
  hide: () => ipcRenderer.send('hide'),
  onState: callback => { const fn = (_, value) => callback(value); ipcRenderer.on('state', fn); return () => ipcRenderer.removeListener('state', fn); },
  onModel: callback => { const fn = (_, value) => callback(value); ipcRenderer.on('model', fn); return () => ipcRenderer.removeListener('model', fn); }
});
