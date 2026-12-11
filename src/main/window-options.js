import { getTitleBarOverlay, normalizeWindowTheme } from '../shared/window-theme.js';

export function createWindowOptions({
  preloadPath,
  theme = 'light',
  bounds = null,
  show = false,
  platform = process.platform
}) {
  const isMac = platform === 'darwin';
  const overlay = getTitleBarOverlay(normalizeWindowTheme(theme));
  const width =
    typeof bounds?.width === 'number' && Number.isFinite(bounds.width)
      ? Math.max(860, Math.round(bounds.width))
      : 1280;
  const height =
    typeof bounds?.height === 'number' && Number.isFinite(bounds.height)
      ? Math.max(580, Math.round(bounds.height))
      : 820;

  const options = {
    width,
    height,
    minWidth: 860,
    minHeight: 580,
    show: Boolean(show),
    backgroundColor: overlay.color,
    // The in-page header is the title bar: hidden keeps the native frame and
    // caption buttons, while macOS uses native traffic lights instead of an overlay.
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 15 } }
      : { titleBarOverlay: overlay }),
    title: 'FuckTypora',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  };

  if (
    typeof bounds?.x === 'number' &&
    Number.isFinite(bounds.x) &&
    typeof bounds?.y === 'number' &&
    Number.isFinite(bounds.y)
  ) {
    options.x = Math.round(bounds.x);
    options.y = Math.round(bounds.y);
  }

  return options;
}
