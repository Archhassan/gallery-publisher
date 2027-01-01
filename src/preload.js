const { contextBridge, ipcRenderer } = require('electron');
const call = name => arg => ipcRenderer.invoke('social:' + name, arg);
contextBridge.exposeInMainWorld('desktopSocial', {
  status: call('status'), connect: call('connect'), selectPage: call('selectPage'),
  disconnect: call('disconnect'), publishFacebook: call('publishFacebook'), publishInstagram: call('publishInstagram')
});
