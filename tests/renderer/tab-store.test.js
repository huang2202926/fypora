import { describe, expect, it } from 'vitest';
import {
  createTab,
  findTabByPath,
  getNextActiveTabId,
  hasDirtyTabs,
  isDisposableUntitledTab
} from '../../src/renderer/tab-store.js';

describe('tab-store helpers', () => {
  it('matches paths case-insensitively and detects disposable untitled tabs', () => {
    const cleanUntitled = createTab(
      { path: '', title: '未命名', content: '', dirty: false },
      { id: 't1', recoveryId: 'r1' }
    );
    const dirtyUntitled = createTab(
      { path: '', title: '未命名', content: 'abc', dirty: true },
      { id: 't2', recoveryId: 'r2' }
    );
    const savedTab = createTab(
      { path: 'C:\\Notes\\A.md', title: 'A.md', content: 'hi', dirty: false },
      { id: 't3', recoveryId: 'r3' }
    );

    expect(isDisposableUntitledTab(cleanUntitled)).toBe(true);
    expect(isDisposableUntitledTab(dirtyUntitled)).toBe(false);
    expect(isDisposableUntitledTab(savedTab)).toBe(false);

    const list = [cleanUntitled, dirtyUntitled, savedTab];
    expect(findTabByPath(list, 'c:\\notes\\a.md')?.id).toBe('t3');
    expect(findTabByPath(list, 'C:\\Notes\\missing.md')).toBeNull();
    expect(hasDirtyTabs([cleanUntitled, savedTab])).toBe(false);
    expect(hasDirtyTabs(list)).toBe(true);
    expect(getNextActiveTabId(list, 't1')).toBe('t2');
    expect(getNextActiveTabId(list, 't3')).toBe('t2');
    expect(getNextActiveTabId([cleanUntitled], 't1')).toBeNull();
  });
});
