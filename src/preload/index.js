import { contextBridge, ipcRenderer, webUtils } from 'electron';

function subscribe(channel, callback, transform = (...args) => args) {
  const listener = (_event, ...args) => callback(...transform(...args));
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('fucktypora', {
  files: {
    open: () => ipcRenderer.invoke('file:open'),
    openFolder: () => ipcRenderer.invoke('file:open-folder'),
    listFolder: (folderPath) => ipcRenderer.invoke('file:list-folder', folderPath),
    openPath: (path) => ipcRenderer.invoke('file:open-path', path),
    convertToUtf8: (path) => ipcRenderer.invoke('file:convert-utf8', path),
    save: (payload) => ipcRenderer.invoke('file:save', payload),
    saveAs: (payload) => ipcRenderer.invoke('file:save-as', payload),
    recent: () => ipcRenderer.invoke('file:recent'),
    clearRecent: () => ipcRenderer.invoke('file:clear-recent'),
    removeRecent: (path) => ipcRenderer.invoke('file:remove-recent', path),
    createInFolder: (folderPath, fileName) =>
      ipcRenderer.invoke('file:create-in-folder', folderPath, fileName),
    rename: (filePath, newName) =>
      ipcRenderer.invoke('file:rename', filePath, newName),
    trash: (filePath) => ipcRenderer.invoke('file:trash', filePath),
    reveal: (targetPath) => ipcRenderer.invoke('file:reveal', targetPath),
    revealImage: (documentPath, source) =>
      ipcRenderer.invoke('file:reveal-image', documentPath, source),
    listFolderFiles: (folderPath) =>
      ipcRenderer.invoke('file:list-folder-files', folderPath),
    watchFolder: (folderPath) =>
      ipcRenderer.invoke('file:watch-folder', folderPath),
    unwatchFolder: () => ipcRenderer.invoke('file:unwatch-folder'),
    info: (path) => ipcRenderer.invoke('file:info', path),
    peek: (path) => ipcRenderer.invoke('file:peek', path),
    toFileUrl: (path) => ipcRenderer.invoke('file:to-url', path),
    resolveImage: (documentPath, source) =>
      ipcRenderer.invoke('file:resolve-image', documentPath, source),
    saveClipboardImage: (documentPath) =>
      ipcRenderer.invoke('file:save-clipboard-image', documentPath),
    importImage: (documentPath, sourcePath) =>
      ipcRenderer.invoke('file:import-image', documentPath, sourcePath),
    exportHtml: (payload) => ipcRenderer.invoke('file:export-html', payload),
    exportPdf: (payload) => ipcRenderer.invoke('file:export-pdf', payload),
    pathForDroppedFile: (file) => {
      try {
        return webUtils.getPathForFile(file) || '';
      } catch {
        return '';
      }
    }
  },
  recovery: {
    write: (entry) => ipcRenderer.invoke('recovery:write', entry),
    list: () => ipcRenderer.invoke('recovery:list'),
    clear: (id) => ipcRenderer.invoke('recovery:clear', id)
  },
  system: {
    platform: process.platform,
    setDirty: (dirty) => ipcRenderer.send('document:set-dirty', Boolean(dirty)),
    setWindowTheme: (theme) => ipcRenderer.send('window:set-theme', theme),
    takePendingOpen: () => ipcRenderer.invoke('app:take-pending-open'),
    resolveClose: (allow) => ipcRenderer.send('window:resolve-close', Boolean(allow)),
    openExternal: (url) => ipcRenderer.invoke('system:open-external', url),
    fetchImage: (url) => ipcRenderer.invoke('system:fetch-image', url),
    editAction: (action) => ipcRenderer.invoke('system:edit-action', action),
    setSpellCheck: (enabled) =>
      ipcRenderer.invoke('system:set-spellcheck', Boolean(enabled)),
    about: () => ipcRenderer.invoke('system:about')
  },
  events: {
    onMenuCommand: (callback) =>
      subscribe('menu:command', callback, (command) => [command]),
    onCloseRequest: (callback) => subscribe('window:close-request', callback),
    onOpenPath: (callback) =>
      subscribe('file:open-from-shell', callback, (path) => [path]),
    onFolderChanged: (callback) =>
      subscribe('folder:changed', callback, (folderPath) => [folderPath])
  }
});
