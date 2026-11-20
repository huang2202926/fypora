import { describe, expect, it } from 'vitest';
import { createWindowOptions } from '../src/main/window-options.js';

describe('main window options', () => {
  it('uses the native Windows title bar so app controls remain clickable', () => {
    const options = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      theme: 'light'
    });

    expect(options.titleBarStyle).toBeUndefined();
    expect(options.titleBarOverlay).toBeUndefined();
    expect(options.backgroundColor).toBe('#f7f2e8');
  });

  it('keeps the renderer isolated and sandboxed', () => {
    const options = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      theme: 'dark'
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
