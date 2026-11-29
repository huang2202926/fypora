import { Buffer } from 'node:buffer';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FileService } from './file-service.js';
import { RecoveryService } from './recovery-service.js';

export function isSafeExternalUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function senderIsWindow(event, getWindow) {
  const window = getWindow();
  return Boolean(window && !window.isDestroyed() && event.sender === window.webContents);
}

export function registerIpcHandlers({
  ipcMain,
  app,
  clipboard,
  dialog,
  shell,
  getWindow,
  getPendingOpenPath,
  showAboutDialog,
  setDocumentDirty,
  setWindowTheme,
  approveClose
}) {
  const userDataPath = app.getPath('userData');
  const fileService = new FileService({
    userDataPath,
    dialog,
    getWindow
  });
  const recoveryService = new RecoveryService(join(userDataPath, 'recovery'));
  const channels = [];

  function handle(channel, listener) {
    channels.push(channel);
    ipcMain.handle(channel, async (event, ...args) => {
      if (!senderIsWindow(event, getWindow)) {
        throw new Error('IPC request did not come from the active editor window.');
      }
      return listener(...args);
    });
  }

  function on(channel, listener) {
    channels.push(channel);
    ipcMain.on(channel, (event, ...args) => {
      if (senderIsWindow(event, getWindow)) {
        listener(...args);
      }
    });
  }

  handle('file:open', () => fileService.openDialog());
  handle('app:take-pending-open', () => getPendingOpenPath());
  handle('file:open-path', (filePath) => fileService.openPath(filePath));
  handle('file:convert-utf8', (filePath) => fileService.convertToUtf8(filePath));
  handle('file:peek', (filePath) => fileService.peekPath(filePath));
  handle('file:save', (payload) => fileService.save(payload));
  handle('file:save-as', (payload) => fileService.saveAs(payload));
  handle('file:recent', () => fileService.readRecent());
  handle('file:remove-recent', (filePath) => fileService.removeRecent(filePath));
  handle('file:info', (filePath) => fileService.getInfo(filePath));
  handle('file:to-url', (filePath) => fileService.toFileUrl(filePath));
  handle('file:resolve-image', (documentPath, source) =>
    fileService.resolveImage(documentPath, source)
  );
  handle('file:save-clipboard-image', async (documentPath) => {
    if (!clipboard?.readImage) {
      throw new Error('Clipboard access is unavailable.');
    }
    const image = clipboard.readImage();
    if (image.isEmpty()) {
      throw new Error('剪贴板中没有图片。');
    }
    return fileService.saveImage(documentPath, image.toPNG(), 'png');
  });
  handle('file:import-image', (documentPath, sourcePath) =>
    fileService.importImage(documentPath, sourcePath)
  );

  handle('file:export-html', async ({ html, defaultPath = '未命名.html' } = {}) => {
    if (typeof html !== 'string' || !html.trim()) {
      throw new TypeError('HTML content is required.');
    }

    const window = getWindow();
    const options = {
      title: '导出 HTML',
      defaultPath,
      filters: [{ name: 'HTML', extensions: ['html', 'htm'] }]
    };
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);

    if (result.canceled || !result.filePath) {
      return null;
    }

    const targetPath = /\.html?$/iu.test(result.filePath)
      ? result.filePath
      : `${result.filePath}.html`;
    await writeFile(targetPath, html, 'utf8');
    return targetPath;
  });

  handle('recovery:write', (entry) => recoveryService.write(entry));
  handle('recovery:list', () => recoveryService.list());
  handle('recovery:clear', (id) => recoveryService.clear(id));

  handle('system:fetch-image', async (url) => {
    if (!isSafeExternalUrl(url)) {
      throw new Error('Only HTTP and HTTPS images can be loaded.');
    }
    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok) {
      throw new Error(`Remote image request failed with HTTP ${response.status}.`);
    }
    const type = String(response.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!type.startsWith('image/')) {
      throw new Error('The remote resource is not an image.');
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 10 * 1024 * 1024) {
      throw new Error('The remote image is larger than 10 MB.');
    }
    return `data:${type};base64,${buffer.toString('base64')}`;
  });

  handle('system:open-external', async (url) => {
    if (!isSafeExternalUrl(url)) {
      throw new Error('Only HTTP and HTTPS links can be opened externally.');
    }
    await shell.openExternal(url);
    return true;
  });

  handle('system:about', () => {
    if (typeof showAboutDialog === 'function') {
      showAboutDialog();
    }
    return true;
  });

  on('document:set-dirty', (dirty) => setDocumentDirty(Boolean(dirty)));
  on('window:set-theme', (theme) => setWindowTheme(theme));
  on('window:resolve-close', (allow) => approveClose(Boolean(allow)));

  return {
    fileService,
    recoveryService,
    dispose() {
      for (const channel of channels) {
        ipcMain.removeHandler(channel);
        ipcMain.removeAllListeners(channel);
      }
    }
  };
}
