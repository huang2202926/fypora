import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SCROLLBAR_IDLE_MS,
  attachAutoHideScrollbars
} from '../../src/renderer/auto-hide-scrollbars.js';

describe('auto-hide scrollbars', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('keeps scrollbars hidden until scroll, resets timer on repeated scrolls, and cleans up', () => {
    vi.useFakeTimers();
    const scroller = document.createElement('div');
    document.body.append(scroller);

    const cleanup = attachAutoHideScrollbars(document, { idleMs: 900 });

    expect(SCROLLBAR_IDLE_MS).toBe(900);
    expect(scroller.classList.contains('is-scrolling')).toBe(false);

    scroller.dispatchEvent(new Event('scroll'));
    expect(scroller.classList.contains('is-scrolling')).toBe(true);

    vi.advanceTimersByTime(600);
    expect(scroller.classList.contains('is-scrolling')).toBe(true);

    scroller.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(600);
    expect(scroller.classList.contains('is-scrolling')).toBe(true);

    vi.advanceTimersByTime(300);
    expect(scroller.classList.contains('is-scrolling')).toBe(false);

    scroller.dispatchEvent(new Event('scroll'));
    expect(scroller.classList.contains('is-scrolling')).toBe(true);

    cleanup();
    expect(scroller.classList.contains('is-scrolling')).toBe(false);

    scroller.dispatchEvent(new Event('scroll'));
    expect(scroller.classList.contains('is-scrolling')).toBe(false);
  });
});
