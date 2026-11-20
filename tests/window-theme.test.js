import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getTitleBarOverlay,
  normalizeWindowTheme
} from '../src/shared/window-theme.js';

describe('window theme', () => {
  it('normalizes unsupported values to the light theme', () => {
    expect(normalizeWindowTheme('dark')).toBe('dark');
    expect(normalizeWindowTheme('light')).toBe('light');
    expect(normalizeWindowTheme('system')).toBe('light');
  });

  it('returns matching native title bar colors for both themes', () => {
    expect(getTitleBarOverlay('light')).toEqual({
      color: '#f7f2e8',
      symbolColor: '#443f39',
      height: 44
    });
    expect(getTitleBarOverlay('dark')).toEqual({
      color: '#171512',
      symbolColor: '#f4eee3',
      height: 44
    });
  });

  it('keeps header controls outside the draggable title region', () => {
    const css = readFileSync(resolve('src/renderer/styles.css'), 'utf8');
    expect(css).toMatch(
      /\.app-header button,\s*\.app-header input,\s*\.header-actions\s*\{[^}]*-webkit-app-region:\s*no-drag/s
    );
  });
});
