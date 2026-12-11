import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  shell
} from 'electron';
import { unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeExternalUrl, registerIpcHandlers } from './ipc.js';
import { extractDocumentArgument } from './open-arguments.js';
import { buildMacMenuTemplate } from './mac-menu.js';
import { createWindowOptions } from './window-options.js';
import {
  DEFAULT_WINDOW_STATE,
  normalizeWindowState,
  readWindowStateSync,
  writeWindowStateSync
} from './window-state.js';
import { getTitleBarOverlay, normalizeWindowTheme } from '../shared/window-theme.js';

const currentDirectory = dirname(fileURLToPath(import.meta.url));

let mainWindow = null;
let documentDirty = false;
let closeApproved = false;
let pendingOpenPath = extractDocumentArgument(process.argv);
let windowStatePath = '';
let persistedWindowState = { ...DEFAULT_WINDOW_STATE };
let windowStateSaveTimer = null;

function captureWindowBounds(win) {
  if (!win || win.isDestroyed()) {
    return persistedWindowState;
  }
  const maximized = win.isMaximized();
  const next = {
    ...persistedWindowState,
    maximized
  };
  if (!win.isMinimized()) {
    const bounds =
      maximized && typeof win.getNormalBounds === 'function'
        ? win.getNormalBounds()
        : win.getBounds();
    next.width = bounds.width;
    next.height = bounds.height;
    next.x = bounds.x;
    next.y = bounds.y;
  }
  persistedWindowState = normalizeWindowState(next);
  return persistedWindowState;
}

function flushWindowStateSave(win) {
  if (windowStateSaveTimer) {
    clearTimeout(windowStateSaveTimer);
    windowStateSaveTimer = null;
  }
  if (win) {
    captureWindowBounds(win);
  }
  writeWindowStateSync(windowStatePath, persistedWindowState);
}

function scheduleWindowStateSave(win) {
  if (windowStateSaveTimer) {
    clearTimeout(windowStateSaveTimer);
  }
  windowStateSaveTimer = setTimeout(() => {
    windowStateSaveTimer = null;
    flushWindowStateSave(win);
  }, 250);
}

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

function openExternalDocumentPath(filePath) {
  const resolvedPath = extractDocumentArgument(['', filePath]);
  if (!resolvedPath) return;
  pendingOpenPath = resolvedPath;
  if (mainWindow && !mainWindow.isDestroyed()) {
    focusMainWindow();
    mainWindow.webContents.send('file:open-from-shell', resolvedPath);
    return;
  }
  if (app.isReady() && BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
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

async function exportPdfDocument({ html, defaultPath = '未命名.pdf' }) {
  const options = {
    title: '导出 PDF',
    defaultPath,
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  };
  const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const result = owner
    ? await dialog.showSaveDialog(owner, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) {
    return null;
  }

  const targetPath = /\.pdf$/iu.test(result.filePath)
    ? result.filePath
    : `${result.filePath}.pdf`;

  const tempHtmlPath = join(
    app.getPath('temp'),
    `fucktypora-pdf-${process.pid}-${Date.now()}.html`
  );
  let pdfWindow = null;

  try {
    await writeFile(tempHtmlPath, html, 'utf8');
    pdfWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    await pdfWindow.loadFile(tempHtmlPath);
    const pdfBuffer = await pdfWindow.webContents.printToPDF({
      printBackground: true
    });
    await writeFile(targetPath, pdfBuffer);
    return targetPath;
  } finally {
    if (pdfWindow && !pdfWindow.isDestroyed()) {
      pdfWindow.destroy();
    }
    await unlink(tempHtmlPath).catch(() => {});
  }
}

function showAboutDialog() {
  const options = {
    type: 'info',
    title: '关于 FuckTypora',
    message: 'FuckTypora',
    detail: '无敌！by Charles Huang'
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

const RENDERER_CRASH_DIALOG = {
  type: 'error',
  title: '页面已停止运行',
  message: '编辑窗口意外停止运行',
  detail: '可以重新载入以继续使用；尚未保存的更改可能已经丢失。',
  buttons: ['重新载入', '退出'],
  defaultId: 0,
  cancelId: 1,
  noLink: true
};

const RENDERER_UNRESPONSIVE_DIALOG = {
  type: 'warning',
  title: '编辑窗口无响应',
  message: '编辑窗口暂时没有响应',
  detail: '可以继续等待，或重新载入窗口；重新载入可能丢失尚未保存的更改。',
  buttons: ['重新载入', '继续等待'],
  defaultId: 1,
  cancelId: 1,
  noLink: true
};

function isWindowUsable(window) {
  return Boolean(
    window &&
      !window.isDestroyed?.() &&
      window.webContents &&
      !window.webContents.isDestroyed?.()
  );
}

// Keeps renderer failures from leaving a dead white window behind. Dialogs are
// serialized so a crash cannot stack a second prompt on top of an unresponsive
// warning, and a failed reload tears the window down instead of retrying.
export function attachRendererResilience(window, { dialog, logger = console } = {}) {
  if (!window?.webContents || typeof dialog?.showMessageBox !== 'function') {
    throw new TypeError('Renderer resilience requires a window and dialog.');
  }

  const contents = window.webContents;
  let disposed = false;
  let cleanedUp = false;
  let crashRecovery = false;
  let reloadPending = false;
  let unresponsiveNotified = false;
  let taskQueue = Promise.resolve();

  function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    contents.removeListener?.('render-process-gone', handleRenderProcessGone);
    contents.removeListener?.('unresponsive', handleUnresponsive);
    contents.removeListener?.('responsive', handleResponsive);
    contents.removeListener?.('did-finish-load', handleDidFinishLoad);
    contents.removeListener?.('did-fail-load', handleDidFailLoad);
    window.removeListener?.('closed', handleClosed);
  }

  function shutdown() {
    if (disposed) return;
    disposed = true;
    cleanup();
    if (window.isDestroyed?.()) return;

    try {
      if (typeof window.destroy === 'function') {
        window.destroy();
      } else {
        window.close();
      }
    } catch (error) {
      logger.error?.('Failed to close the editor window after a renderer failure.', error);
      try {
        window.close();
      } catch (closeError) {
        logger.error?.('Failed to force-close the editor window.', closeError);
      }
    }
  }

  function reloadWindow() {
    if (disposed) return;
    if (!isWindowUsable(window)) {
      shutdown();
      return;
    }

    reloadPending = true;
    try {
      const result = contents.reload();
      if (result && typeof result.catch === 'function') {
        result.catch((error) => {
          logger.error?.('Failed to reload the editor window.', error);
          shutdown();
        });
      }
    } catch (error) {
      reloadPending = false;
      logger.error?.('Failed to reload the editor window.', error);
      shutdown();
    }
  }

  async function askToReload(options) {
    if (disposed) return null;
    if (!isWindowUsable(window)) {
      shutdown();
      return null;
    }

    try {
      const result = await dialog.showMessageBox(window, options);
      return typeof result?.response === 'number' ? result.response : null;
    } catch (error) {
      logger.error?.('Failed to show the renderer recovery dialog.', error);
      shutdown();
      return null;
    }
  }

  function enqueue(task) {
    taskQueue = taskQueue.then(task).catch((error) => {
      logger.error?.('Renderer recovery failed.', error);
      shutdown();
    });
  }

  function handleRenderProcessGone(_event, details) {
    if (disposed || crashRecovery || details?.reason === 'clean-exit') return;
    crashRecovery = true;
    unresponsiveNotified = true;

    enqueue(async () => {
      if (disposed || reloadPending) return;
      const response = await askToReload(RENDERER_CRASH_DIALOG);
      if (response === 0) {
        reloadWindow();
      } else if (response !== null) {
        shutdown();
      }
    });
  }

  function handleUnresponsive() {
    if (disposed || crashRecovery || unresponsiveNotified) return;
    unresponsiveNotified = true;

    enqueue(async () => {
      if (disposed || crashRecovery || reloadPending) return;
      const response = await askToReload(RENDERER_UNRESPONSIVE_DIALOG);
      if (response === 0) {
        reloadWindow();
      }
    });
  }

  function handleResponsive() {
    if (disposed) return;
    unresponsiveNotified = false;
  }

  function handleDidFinishLoad() {
    if (disposed) return;
    reloadPending = false;
    crashRecovery = false;
    unresponsiveNotified = false;
  }

  function handleDidFailLoad(_event, errorCode, errorDescription, _url, isMainFrame) {
    if (disposed || !reloadPending || isMainFrame === false) return;
    reloadPending = false;
    logger.error?.(
      `Renderer reload failed (${errorCode}: ${errorDescription ?? 'unknown'}).`
    );
    shutdown();
  }

  function handleClosed() {
    disposed = true;
    cleanup();
  }

  contents.on('render-process-gone', handleRenderProcessGone);
  contents.on('unresponsive', handleUnresponsive);
  contents.on('responsive', handleResponsive);
  contents.on('did-finish-load', handleDidFinishLoad);
  contents.on('did-fail-load', handleDidFailLoad);
  window.once?.('closed', handleClosed);

  return cleanup;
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
      preloadPath: join(currentDirectory, '../preload/index.js'),
      theme: persistedWindowState.theme,
      bounds: persistedWindowState,
      show: false
    })
  );

  window.once('ready-to-show', () => {
    if (window.isDestroyed()) return;
    if (persistedWindowState.maximized) {
      window.maximize();
    }
    window.show();
  });

  const handleWindowStateChange = () => {
    captureWindowBounds(window);
    scheduleWindowStateSave(window);
  };
  window.on('resize', handleWindowStateChange);
  window.on('move', handleWindowStateChange);
  window.on('maximize', handleWindowStateChange);
  window.on('unmaximize', handleWindowStateChange);

  window.on('close', (event) => {
    captureWindowBounds(window);
    flushWindowStateSave(window);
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
  attachRendererResilience(window, { dialog });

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

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    openExternalDocumentPath(filePath);
  });

  app.whenReady().then(() => {
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(
        Menu.buildFromTemplate(
          buildMacMenuTemplate({
            appName: app.name || 'FuckTypora',
            onAbout: showAboutDialog
          })
        )
      );
    } else {
      // No menu bar on Windows: the header inside the page is the only chrome.
      Menu.setApplicationMenu(null);
    }

    windowStatePath = join(app.getPath('userData'), 'window-state.json');
    persistedWindowState = readWindowStateSync(
      windowStatePath,
      screen.getAllDisplays()
    );
    nativeTheme.themeSource = persistedWindowState.theme;

    registerIpcHandlers({
      ipcMain,
      app,
      clipboard,
      dialog,
      shell,
      getWindow: () => mainWindow,
      getPendingOpenPath: takePendingOpenPath,
      showAboutDialog,
      setDocumentDirty: (dirty) => {
        documentDirty = dirty;
      },
      setWindowTheme: (theme) => {
        const normalized = normalizeWindowTheme(theme);
        persistedWindowState = normalizeWindowState({
          ...persistedWindowState,
          theme: normalized
        });
        flushWindowStateSave(mainWindow);
        if (!mainWindow || mainWindow.isDestroyed()) return;
        nativeTheme.themeSource = normalized;
        const overlay = getTitleBarOverlay(normalized);
        mainWindow.setBackgroundColor(overlay.color);
        if (
          process.platform !== 'darwin' &&
          typeof mainWindow.setTitleBarOverlay === 'function'
        ) {
          mainWindow.setTitleBarOverlay(overlay);
        }
      },
      approveClose: (allow) => {
        if (!allow) {
          return;
        }
        closeApproved = true;
        mainWindow?.close();
      },
      exportPdf: exportPdfDocument,
      setSpellCheck: (enabled) => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.webContents.session.setSpellCheckerEnabled(Boolean(enabled));
        if (enabled) {
          mainWindow.webContents.session.setSpellCheckerLanguages(['en-US']);
        }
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
