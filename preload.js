'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  cfg: ipcRenderer.sendSync('sync:cfg'),
  get: k => ipcRenderer.sendSync('sync:get', k),
  set: (k, v) => ipcRenderer.sendSync('sync:set', k, v),
  exists: p => ipcRenderer.sendSync('sync:exists', p),
  log: (tag, t, lvl) => ipcRenderer.sendSync('sync:log', tag, t, lvl),
  call: (name, arg) => ipcRenderer.invoke('call', name, arg),
  on: (ch, fn) => { ipcRenderer.on(ch, (e, d) => fn(d)); }
});
