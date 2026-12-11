import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WINDOW_STATE,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  normalizeWindowState,
  readWindowStateSync,
  writeWindowStateSync
} from '../../src/main/window-state.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  );
});

async function makeTempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'fucktypora-winstate-'));
  temporaryDirectories.push(dir);
  return dir;
}

describe('window-state persistence', () => {
  const primaryDisplay = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];

  it('clamps undersized bounds and normalizes theme', () => {
    const normalized = normalizeWindowState({
      width: 400,
      height: 300,
      x: null,
      y: null,
      maximized: true,
      theme: 'dark'
    });

    expect(normalized).toEqual({
      width: MIN_WINDOW_WIDTH,
      height: MIN_WINDOW_HEIGHT,
      x: null,
      y: null,
      maximized: true,
      theme: 'dark'
    });
  });

  it('preserves bounds that overlap a visible display', () => {
    const normalized = normalizeWindowState(
      { width: 1400, height: 900, x: 120, y: 80, maximized: false, theme: 'light' },
      primaryDisplay
    );

    expect(normalized).toEqual({
      width: 1400,
      height: 900,
      x: 120,
      y: 80,
      maximized: false,
      theme: 'light'
    });
  });

  it('resets off-screen coordinates to null so window centers on launch', () => {
    const normalized = normalizeWindowState(
      { width: 1280, height: 820, x: 4000, y: 2000, maximized: false, theme: 'dark' },
      primaryDisplay
    );

    expect(normalized.x).toBeNull();
    expect(normalized.y).toBeNull();
    expect(normalized.width).toBe(1280);
    expect(normalized.height).toBe(820);
    expect(normalized.theme).toBe('dark');
  });

  it('round-trips window state and falls back cleanly on corrupt JSON', async () => {
    const dir = await makeTempDir();
    const statePath = join(dir, 'nested', 'window-state.json');

    expect(readWindowStateSync(statePath, primaryDisplay)).toEqual(
      DEFAULT_WINDOW_STATE
    );

    const written = writeWindowStateSync(statePath, {
      width: 1360,
      height: 860,
      x: 100,
      y: 60,
      maximized: true,
      theme: 'dark'
    });
    expect(written).toBe(true);
    expect(readWindowStateSync(statePath, primaryDisplay)).toEqual({
      width: 1360,
      height: 860,
      x: 100,
      y: 60,
      maximized: true,
      theme: 'dark'
    });

    const raw = JSON.parse(await readFile(statePath, 'utf8'));
    expect(raw.theme).toBe('dark');

    await writeFile(statePath, '{not-valid-json', 'utf8');
    expect(readWindowStateSync(statePath, primaryDisplay)).toEqual(
      DEFAULT_WINDOW_STATE
    );
  });
});
