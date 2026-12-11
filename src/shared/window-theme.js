const TITLE_BAR_THEMES = Object.freeze({
  light: Object.freeze({
    color: '#ffffff',
    symbolColor: '#24292f',
    height: 44
  }),
  dark: Object.freeze({
    color: '#1e1e1e',
    symbolColor: '#e5e7eb',
    height: 44
  })
});

export function normalizeWindowTheme(theme) {
  return theme === 'dark' ? 'dark' : 'light';
}

export function getTitleBarOverlay(theme) {
  return TITLE_BAR_THEMES[normalizeWindowTheme(theme)];
}
