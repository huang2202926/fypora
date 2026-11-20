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

});
