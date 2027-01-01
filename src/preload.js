const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = name => arg => ipcRenderer.invoke('social:' + name, arg);
contextBridge.exposeInMainWorld('desktopSocial', {
  status: call('status'), connect: call('connect'), selectPage: call('selectPage'),
  disconnect: call('disconnect'), publishFacebook: call('publishFacebook'), publishInstagram: call('publishInstagram')
});
contextBridge.exposeInMainWorld('desktopVideo', {
  compress: async (file, onProgress) => {
    const listener = (e, p) => onProgress(p);
    ipcRenderer.on('video:progress', listener);
    try { return await ipcRenderer.invoke('video:compress', webUtils.getPathForFile(file)); }
    finally { ipcRenderer.removeListener('video:progress', listener); }
  }
});
