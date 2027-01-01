const { app, BrowserWindow, shell, Menu, ipcMain, safeStorage, net } = require('electron');
const path = require('path');
const fs = require('fs');
const createSocial = require('./social');

const storeFile = () => path.join(app.getPath('userData'), 'social.bin');
// Keys are encrypted with the Windows account (DPAPI); they are never written as plain text
function load() {
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(storeFile()))); } catch (e) { return null; }
}
function save(data) {
  if (!data) { fs.rmSync(storeFile(), { force: true }); return; }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('التشفير غير متوفر على هذا الجهاز، فلم أحفظ المفاتيح.');
  fs.writeFileSync(storeFile(), safeStorage.encryptString(JSON.stringify(data)));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, title: 'ناشر المعرض - المركز المعماري',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'preload.js') }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
}

app.whenReady().then(() => {
  const social = createSocial({ fetch: (u, o) => net.fetch(u, o), load, save });
  for (const name of Object.keys(social)) {
    ipcMain.handle('social:' + name, async (event, arg) => {
      if (!event.senderFrame || !event.senderFrame.url.startsWith('file:')) return { ok: false, error: 'مرفوض' };
      try { return { ok: true, data: await social[name](arg) }; }
      catch (e) { return { ok: false, error: e.message }; }
    });
  }
  createWindow();
});
app.on('window-all-closed', () => app.quit());
