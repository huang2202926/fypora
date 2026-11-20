import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSafeExternalUrl, registerIpcHandlers } from './ipc.js';
import { extractDocumentArgument } from './open-arguments.js';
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

function installApplicationMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '新建文档', accelerator: 'CommandOrControl+N', click: () => sendCommand('new-document') },
        { label: '打开…', accelerator: 'CommandOrControl+O', click: () => sendCommand('open-document') },
        { type: 'separator' },
        { label: '保存', accelerator: 'CommandOrControl+S', click: () => sendCommand('save-document') },
        { label: '另存为…', accelerator: 'CommandOrControl+Shift+S', click: () => sendCommand('save-as') },
        { label: '导出 HTML…', accelerator: 'CommandOrControl+Shift+E', click: () => sendCommand('export-html') },
        { type: 'separator' },
        { label: '退出', role: 'quit' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' },
        { type: 'separator' },
        { label: '查找', accelerator: 'CommandOrControl+F', click: () => sendCommand('find') }
      ]
    },
    {
      label: '视图',
      submenu: [
        { label: '即时模式', accelerator: 'CommandOrControl+Shift+1', click: () => sendCommand('instant-mode') },
        { label: '源码模式', accelerator: 'CommandOrControl+Shift+2', click: () => sendCommand('source-mode') },
        { label: '分栏模式', accelerator: 'CommandOrControl+Shift+3', click: () => sendCommand('split-mode') },
        { type: 'separator' },
        { label: '专注模式', accelerator: 'F11', click: () => sendCommand('toggle-focus') },
        { label: '打字机模式', click: () => sendCommand('toggle-typewriter') },
        { label: '切换主题', accelerator: 'CommandOrControl+Shift+T', click: () => sendCommand('toggle-theme') },
        { type: 'separator' },
        { label: '命令面板', accelerator: 'CommandOrControl+Shift+P', click: () => sendCommand('open-palette') },
        { type: 'separator' },
        { label: '放大界面', role: 'zoomIn' },
        { label: '缩小界面', role: 'zoomOut' },
        { label: '重置缩放', role: 'resetZoom' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于墨屿',
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: '关于墨屿',
              message: '墨屿 Inkstone',
              detail: '一个本地优先的 Windows Markdown 编辑器。'
            });
          }
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  documentDirty = false;
  closeApproved = false;

  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 580,
    backgroundColor: '#f7f2e8',
    title: 'Inkstone',
    titleBarStyle: 'hidden',
    titleBarOverlay: getTitleBarOverlay('light'),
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

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    openFromSecondInstance(argv);
  });

  app.whenReady().then(() => {
    registerIpcHandlers({
      ipcMain,
      app,
      dialog,
      shell,
      getWindow: () => mainWindow,
      getPendingOpenPath: takePendingOpenPath,
      setDocumentDirty: (dirty) => {
        documentDirty = dirty;
      },
      setWindowTheme: (theme) => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.setTitleBarOverlay(getTitleBarOverlay(theme));
        mainWindow.setBackgroundColor(getTitleBarOverlay(theme).color);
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
    installApplicationMenu();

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
