const TITLE_BAR_THEMES = Object.freeze({
  light: Object.freeze({
    color: '#f7f2e8',
    symbolColor: '#443f39',
    height: 58
  }),
  dark: Object.freeze({
    color: '#171512',
    symbolColor: '#f4eee3',
    height: 58
  })
});

export function normalizeWindowTheme(theme) {
  return theme === 'dark' ? 'dark' : 'light';
}

export function getTitleBarOverlay(theme) {
  return TITLE_BAR_THEMES[normalizeWindowTheme(theme)];
}
