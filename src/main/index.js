import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  shell
} from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeExternalUrl, registerIpcHandlers } from './ipc.js';
import { extractDocumentArgument } from './open-arguments.js';
import { createWindowOptions } from './window-options.js';
import { getTitleBarOverlay } from '../shared/window-theme.js';

const currentDirectory = dirname(fileURLToPath(import.meta.url));

let mainWindow = null;
let documentDirty = false;
let closeApproved = false;
let pendingOpenPath = extractDocumentArgument(process.argv);

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function takePendingOpenPath() {
  const filePath = pendingOpenPath;
  pendingOpenPath = null;
  return filePath;
}

function openFromSecondInstance(argv) {
  focusMainWindow();
  const filePath = extractDocumentArgument(argv);
  if (!filePath) return;
  pendingOpenPath = filePath;
  mainWindow?.webContents.send('file:open-from-shell', filePath);
}

function sendCommand(command) {
  mainWindow?.webContents.send('menu:command', command);
}

const ZOOM_STEP = 0.5;
const ZOOM_LIMIT = 3;

function showAboutDialog() {
  const options = {
    type: 'info',
    title: '关于 FuckTypora',
    message: 'FuckTypora',
    detail: '一个本地优先的 Windows Markdown 编辑器。'
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    void dialog.showMessageBox(mainWindow, options);
    return;
  }
  void dialog.showMessageBox(options);
}

function setZoomLevel(window, level) {
  if (window.isDestroyed()) {
    return;
  }
  const clamped = Math.min(ZOOM_LIMIT, Math.max(-ZOOM_LIMIT, level));
  window.webContents.setZoomLevel(clamped);
}

// The window carries no menu bar, so the few accelerators that only lived in
// the application menu are dispatched here. Everything else is already mapped
// by the renderer keymap, and CodeMirror owns the editing shortcuts.
function attachWindowShortcuts(window) {
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return;
    }
    const primary = input.control || input.meta;
    if (!primary) {
      return;
    }

    if (input.shift && input.code === 'KeyE') {
      event.preventDefault();
      sendCommand('export-html');
      return;
    }

    if (input.key === '=' || input.key === '+') {
      event.preventDefault();
      setZoomLevel(window, window.webContents.getZoomLevel() + ZOOM_STEP);
    } else if (input.key === '-' || input.key === '_') {
      event.preventDefault();
      setZoomLevel(window, window.webContents.getZoomLevel() - ZOOM_STEP);
    } else if (input.key === '0') {
      event.preventDefault();
      setZoomLevel(window, 0);
    }
  });
}

function createWindow() {
  documentDirty = false;
  closeApproved = false;

  const window = new BrowserWindow(
    createWindowOptions({
      preloadPath: join(currentDirectory, '../preload/index.js')
    })
  );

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

  attachWindowShortcuts(window);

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

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    openFromSecondInstance(argv);
  });

  app.whenReady().then(() => {
    // No menu bar: the header inside the page is the only chrome.
    Menu.setApplicationMenu(null);

    registerIpcHandlers({
      ipcMain,
      app,
      dialog,
      shell,
      getWindow: () => mainWindow,
      getPendingOpenPath: takePendingOpenPath,
      showAboutDialog,
      setDocumentDirty: (dirty) => {
        documentDirty = dirty;
      },
      setWindowTheme: (theme) => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        nativeTheme.themeSource = theme === 'dark' ? 'dark' : 'light';
        const overlay = getTitleBarOverlay(theme);
        mainWindow.setBackgroundColor(overlay.color);
        mainWindow.setTitleBarOverlay(overlay);
      },
      approveClose: (allow) => {
        if (!allow) {
          return;
        }
        closeApproved = true;
        mainWindow?.close();
      }
    });

    createWindow();


    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
