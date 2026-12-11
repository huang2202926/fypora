import { Buffer } from 'node:buffer';
import { watch } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileService, isDocumentPath, isImagePath } from './file-service.js';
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
  approveClose,
  exportPdf = null,
  setSpellCheck = null
}) {
  const userDataPath = app.getPath('userData');
  const fileService = new FileService({
    userDataPath,
    dialog,
    getWindow
  });
  const recoveryService = new RecoveryService(join(userDataPath, 'recovery'));
  const channels = [];
  let activeWatcher = null;
  let watchTimer = null;

  function stopFolderWatch() {
    clearTimeout(watchTimer);
    watchTimer = null;
    if (activeWatcher) {
      try {
        activeWatcher.close();
      } catch {
        // Watcher cleanup is best-effort.
      }
      activeWatcher = null;
    }
  }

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
  handle('file:open-folder', () => fileService.openFolderDialog());
  handle('file:list-folder', (folderPath) => fileService.listFolder(folderPath));
  handle('app:take-pending-open', () => getPendingOpenPath());
  handle('file:open-path', (filePath) => fileService.openPath(filePath));
  handle('file:convert-utf8', (filePath) => fileService.convertToUtf8(filePath));
  handle('file:peek', (filePath) => fileService.peekPath(filePath));
  handle('file:save', (payload) => fileService.save(payload));
  handle('file:save-as', (payload) => fileService.saveAs(payload));
  handle('file:recent', () => fileService.readRecent());
  handle('file:clear-recent', () => fileService.clearRecent());
  handle('file:remove-recent', (filePath) => fileService.removeRecent(filePath));
  handle('file:create-in-folder', (folderPath, fileName) =>
    fileService.createFileInFolder(folderPath, fileName)
  );
  handle('file:rename', (filePath, newName) =>
    fileService.renameDocument(filePath, newName)
  );
  handle('file:trash', async (filePath) => {
    if (!isDocumentPath(filePath)) {
      throw new Error('Only Markdown and plain-text documents can be trashed.');
    }
    await shell.trashItem(filePath);
    await fileService.removeRecent(filePath).catch(() => {});
    return true;
  });
  handle('file:reveal', (targetPath) => {
    if (typeof targetPath !== 'string' || !isAbsolute(targetPath)) {
      throw new TypeError('Absolute path required.');
    }
    shell.showItemInFolder(targetPath);
    return true;
  });
  handle('file:reveal-image', (documentPath, source) => {
    const raw = String(source ?? '').trim();
    if (!raw || /^(?:https?:|data:|blob:)/iu.test(raw)) {
      return false;
    }
    let resolvedPath = '';
    if (/^file:/iu.test(raw)) {
      try {
        resolvedPath = fileURLToPath(raw);
      } catch {
        return false;
      }
    } else if (isDocumentPath(documentPath)) {
      resolvedPath = resolve(dirname(documentPath), raw);
    }
    if (!resolvedPath || !isImagePath(resolvedPath)) {
      return false;
    }
    shell.showItemInFolder(resolvedPath);
    return true;
  });
  handle('file:list-folder-files', (folderPath) =>
    fileService.listFolderFilesRecursive(folderPath)
  );
  handle('file:watch-folder', (folderPath) => {
    stopFolderWatch();
    if (typeof folderPath !== 'string' || !isAbsolute(folderPath)) {
      return false;
    }
    try {
      activeWatcher = watch(folderPath, { persistent: false }, () => {
        clearTimeout(watchTimer);
        watchTimer = setTimeout(() => {
          const window = getWindow();
          if (window && !window.isDestroyed()) {
            window.webContents.send('folder:changed', folderPath);
          }
        }, 250);
      });
      activeWatcher.on('error', stopFolderWatch);
      return true;
    } catch {
      return false;
    }
  });
  handle('file:unwatch-folder', () => {
    stopFolderWatch();
    return true;
  });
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

  handle(
    'file:export-html',
    async ({
      html,
      defaultPath = '未命名.html',
      documentPath = '',
      inlineImages = true
    } = {}) => {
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
      const finalHtml =
        inlineImages && documentPath
          ? await fileService.inlineLocalImagesInHtml(html, documentPath)
          : html;
      await writeFile(targetPath, finalHtml, 'utf8');
      return targetPath;
    }
  );

  handle(
    'file:export-pdf',
    async ({
      html,
      defaultPath = '未命名.pdf',
      documentPath = '',
      inlineImages = true
    } = {}) => {
      if (typeof html !== 'string' || !html.trim()) {
        throw new TypeError('HTML content is required.');
      }
      if (typeof exportPdf !== 'function') {
        throw new Error('PDF export is unavailable.');
      }
      const processed =
        inlineImages && documentPath
          ? await fileService.inlineLocalImagesInHtml(html, documentPath)
          : html;
      return exportPdf({ html: processed, defaultPath });
    }
  );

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

  handle('system:set-spellcheck', (enabled) => {
    setSpellCheck?.(Boolean(enabled));
    return true;
  });

  handle('system:edit-action', (action) => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return false;
    if (!['cut', 'copy', 'paste', 'selectAll'].includes(action)) {
      return false;
    }
    window.webContents[action]?.();
    return true;
  });

  on('document:set-dirty', (dirty) => setDocumentDirty(Boolean(dirty)));
  on('window:set-theme', (theme) => setWindowTheme(theme));
  on('window:resolve-close', (allow) => approveClose(Boolean(allow)));

  return {
    fileService,
    recoveryService,
    dispose() {
      stopFolderWatch();
      for (const channel of channels) {
        ipcMain.removeHandler(channel);
        ipcMain.removeAllListeners(channel);
      }
    }
  };
}
