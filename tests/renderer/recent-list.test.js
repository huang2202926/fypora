import { describe, expect, it } from 'vitest';
import {
  getCompactDirectory,
  getParentDirectory,
  renderRecentList
} from '../../src/renderer/ui-render.js';

describe('recent document list', () => {
  it('derives Windows and POSIX parent directories without touching file names', () => {
    expect(getParentDirectory('C:\\notes\\projects\\draft.md')).toBe(
      'C:\\notes\\projects'
    );
    expect(getParentDirectory('C:\\draft.md')).toBe('C:\\');
    expect(getParentDirectory('/home/me/draft.md')).toBe('/home/me');
    expect(getParentDirectory('draft.md')).toBe('');
    expect(getParentDirectory('')).toBe('');
  });

  it('shortens deep directories to their final two segments', () => {
    expect(getCompactDirectory('C:\\notes\\projects\\draft.md')).toBe(
      '…\\notes\\projects'
    );
    expect(
      getCompactDirectory('C:\\Users\\Intel\\AppData\\Local\\Temp\\doc.md')
    ).toBe('…\\Local\\Temp');
    expect(getCompactDirectory('D:\\draft.md')).toBe('D:\\');
    expect(getCompactDirectory('draft.md')).toBe('');
  });

  it('renders the parent directory under the file name and keeps row actions indexed', () => {
    const container = document.createElement('div');
    renderRecentList(
      container,
      [
        { name: 'draft.md', path: 'C:\\notes\\projects\\draft.md' },
        { name: 'todo.md', path: 'D:\\work\\todo.md' }
      ],
      {
        fileIconMarkup: '<svg data-icon="file"></svg>',
        removeIconMarkup: '<svg data-icon="remove"></svg>'
      }
    );

    const items = [...container.querySelectorAll('.recent-item')];
    expect(items).toHaveLength(2);

    const firstOpen = items[0].querySelector('.recent-open');
    expect(firstOpen.dataset.recentIndex).toBe('0');
    expect(firstOpen.title).toBe('C:\\notes\\projects\\draft.md');
    expect(firstOpen.querySelector('[data-icon="file"]')).not.toBeNull();

    const meta = firstOpen.querySelector('.recent-meta');
    expect([...meta.children].map((node) => node.className)).toEqual([
      'recent-name',
      'recent-dir'
    ]);
    expect(meta.querySelector('.recent-name').textContent).toBe('draft.md');
    expect(meta.querySelector('.recent-dir').textContent).toBe(
      '…\\notes\\projects'
    );
    expect(meta.querySelector('.recent-dir').title).toBe('C:\\notes\\projects');

    const firstRemove = items[0].querySelector('[data-remove-recent]');
    expect(firstRemove.dataset.removeRecent).toBe('0');
    expect(firstRemove.getAttribute('aria-label')).toContain('draft.md');
    expect(firstRemove.querySelector('[data-icon="remove"]')).not.toBeNull();
  });

  it('omits the directory line for bare names and renders an empty state', () => {
    const container = document.createElement('div');
    renderRecentList(container, [{ name: 'loose.md', path: 'loose.md' }]);
    expect(container.querySelector('.recent-dir')).toBeNull();
    expect(container.querySelector('.recent-name').textContent).toBe('loose.md');

    renderRecentList(container, []);
    expect(container.querySelector('.recent-empty')?.textContent).toBe(
      '暂无最近文档'
    );
  });
});
