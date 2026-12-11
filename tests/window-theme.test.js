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
      color: '#ffffff',
      symbolColor: '#24292f',
      height: 44
    });
    expect(getTitleBarOverlay('dark')).toEqual({
      color: '#1e1e1e',
      symbolColor: '#e5e7eb',
      height: 44
    });
  });

});
