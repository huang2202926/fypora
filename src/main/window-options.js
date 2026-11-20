import { getTitleBarOverlay, normalizeWindowTheme } from '../shared/window-theme.js';

export function createWindowOptions({ preloadPath, theme = 'light' }) {
  return {
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 580,
    backgroundColor: getTitleBarOverlay(normalizeWindowTheme(theme)).color,
    title: 'Inkstone',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  };
}
