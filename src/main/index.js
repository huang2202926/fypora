import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDirectory = dirname(fileURLToPath(import.meta.url));

let mainWindow = null;
let documentDirty = false;
let closeApproved = false;

function isSafeExternalUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 580,
    backgroundColor: '#f7f2e8',
    title: 'Inkstone',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#f7f2e8',
      symbolColor: '#443f39',
      height: 44
    },
    webPreferences: {
      preload: join(currentDirectory, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  window.on('close', (event) => {
    if (!documentDirty || closeApproved) {
      return;
    }

    event.preventDefault();
    window.webContents.send('window:close-request');
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, url) => {
    if (url === window.webContents.getURL()) {
      return;
    }

    event.preventDefault();
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(join(currentDirectory, '../renderer/index.html'));
  }

  mainWindow = window;
}

ipcMain.on('document:set-dirty', (_event, dirty) => {
  documentDirty = Boolean(dirty);
});

ipcMain.on('window:resolve-close', (_event, allow) => {
  if (!allow) {
    return;
  }

  closeApproved = true;
  mainWindow?.close();
});

ipcMain.handle('system:open-external', async (_event, url) => {
  if (!isSafeExternalUrl(url)) {
    throw new Error('Only HTTP and HTTPS links can be opened externally.');
  }

  await shell.openExternal(url);
  return true;
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
