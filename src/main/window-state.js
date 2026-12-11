import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeWindowTheme } from '../shared/window-theme.js';

export const MIN_WINDOW_WIDTH = 860;
export const MIN_WINDOW_HEIGHT = 580;

export const DEFAULT_WINDOW_STATE = Object.freeze({
  width: 1280,
  height: 820,
  x: null,
  y: null,
  maximized: false,
  theme: 'light'
});

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(value)
    : null;
}

function isRectVisibleOnDisplay(rect, display) {
  const area = display?.workArea ?? display?.bounds;
  if (!area) return false;
  const overlapX =
    Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x);
  const overlapY =
    Math.min(rect.y + rect.height, area.y + area.height) - Math.max(rect.y, area.y);
  return overlapX >= 100 && overlapY >= 80;
}

export function normalizeWindowState(raw, displays = []) {
  const rawWidth = finiteNumber(raw?.width);
  const rawHeight = finiteNumber(raw?.height);
  const width =
    rawWidth !== null
      ? Math.max(MIN_WINDOW_WIDTH, rawWidth)
      : DEFAULT_WINDOW_STATE.width;
  const height =
    rawHeight !== null
      ? Math.max(MIN_WINDOW_HEIGHT, rawHeight)
      : DEFAULT_WINDOW_STATE.height;

  let x = finiteNumber(raw?.x);
  let y = finiteNumber(raw?.y);
  if (x === null || y === null) {
    x = null;
    y = null;
  } else if (Array.isArray(displays) && displays.length > 0) {
    const visible = displays.some((display) =>
      isRectVisibleOnDisplay({ x, y, width, height }, display)
    );
    if (!visible) {
      x = null;
      y = null;
    }
  }

  return {
    width,
    height,
    x,
    y,
    maximized: Boolean(raw?.maximized),
    theme: normalizeWindowTheme(raw?.theme)
  };
}

export function readWindowStateSync(filePath, displays = []) {
  if (!filePath) return { ...DEFAULT_WINDOW_STATE };
  try {
    const raw = readFileSync(filePath, 'utf8');
    return normalizeWindowState(JSON.parse(raw), displays);
  } catch {
    return { ...DEFAULT_WINDOW_STATE };
  }
}

export function writeWindowStateSync(filePath, state) {
  if (!filePath) return false;
  try {
    const normalized = normalizeWindowState(state);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}
