import { describe, expect, it } from 'vitest';
import { createWindowOptions } from '../src/main/window-options.js';

describe('main window options', () => {
  it('hides the Windows title bar and tints the native caption overlay', () => {
    const options = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      theme: 'light',
      platform: 'win32'
    });

    expect(options.titleBarStyle).toBe('hidden');
    expect(options.titleBarOverlay).toEqual({
      color: '#ffffff',
      symbolColor: '#24292f',
      height: 44
    });
    expect(options.backgroundColor).toBe('#ffffff');
  });

  it('keeps the renderer isolated and sandboxed', () => {
    const options = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      theme: 'dark',
      platform: 'win32'
    });

    expect(options.titleBarOverlay).toMatchObject({
      color: '#1e1e1e',
      symbolColor: '#e5e7eb'
    });
    expect(options.webPreferences).toMatchObject({
      preload: 'C:\\App\\preload.js',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    });
    expect(options.backgroundColor).toBe('#1e1e1e');
  });

  it('defaults show to false and applies bounds only when coordinates are finite', () => {
    const withoutCoords = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      bounds: { width: 1440, height: 900, x: null, y: null }
    });
    expect(withoutCoords.show).toBe(false);
    expect(withoutCoords.width).toBe(1440);
    expect(withoutCoords.height).toBe(900);
    expect('x' in withoutCoords).toBe(false);
    expect('y' in withoutCoords).toBe(false);

    const withCoords = createWindowOptions({
      preloadPath: 'C:\\App\\preload.js',
      bounds: { width: 500, height: 400, x: 150, y: 90 },
      show: true
    });
    expect(withCoords.show).toBe(true);
    expect(withCoords.width).toBe(860);
    expect(withCoords.height).toBe(580);
    expect(withCoords.x).toBe(150);
    expect(withCoords.y).toBe(90);
  });

  it('uses native traffic lights without titleBarOverlay on macOS', () => {
    const options = createWindowOptions({
      preloadPath: '/Applications/FuckTypora.app/Contents/Resources/app/preload.js',
      theme: 'light',
      platform: 'darwin'
    });

    expect(options.titleBarStyle).toBe('hidden');
    expect(options.trafficLightPosition).toEqual({ x: 14, y: 15 });
    expect('titleBarOverlay' in options).toBe(false);
  });
});
