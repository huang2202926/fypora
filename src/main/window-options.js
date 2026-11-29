import { getTitleBarOverlay, normalizeWindowTheme } from '../shared/window-theme.js';

export function createWindowOptions({ preloadPath, theme = 'light' }) {
  const overlay = getTitleBarOverlay(normalizeWindowTheme(theme));

  return {
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 580,
    backgroundColor: overlay.color,
    // The in-page header is the title bar: hidden keeps the native frame and
    // caption buttons, the overlay tints them to match the writing surface.
    titleBarStyle: 'hidden',
    titleBarOverlay: overlay,
    title: 'FuckTypora',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  };
}
