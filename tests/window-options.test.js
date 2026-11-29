import { describe, expect, it } from 'vitest';
import { createWindowOptions } from '../src/main/window-options.js';

describe('main window options', () => {
  it('hides the Windows title bar and tints the native caption overlay', () => {
    const options = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      theme: 'light'
    });

    expect(options.titleBarStyle).toBe('hidden');
    expect(options.titleBarOverlay).toEqual({
      color: '#f7f2e8',
      symbolColor: '#443f39',
      height: 58
    });
    expect(options.backgroundColor).toBe('#f7f2e8');
  });

  it('keeps the renderer isolated and sandboxed', () => {
    const options = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      theme: 'dark'
    });

    expect(options.titleBarOverlay).toMatchObject({
      color: '#171512',
      symbolColor: '#f4eee3'
    });
    expect(options.webPreferences).toMatchObject({
      preload: 'C:\\App\\preload.js',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    });
    expect(options.backgroundColor).toBe('#171512');
  });
});
