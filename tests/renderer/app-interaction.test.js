import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createDesktopMock() {
  return {
    files: {
      open: vi.fn(async () => ({
        path: 'C:\\notes\\opened.md',
        name: 'opened.md',
        content: '# 已打开文件',
        encoding: 'utf8',
        bom: false,
        mtimeMs: 10
      })),
      openPath: vi.fn(),
      convertToUtf8: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      recent: vi.fn(async () => []),
      removeRecent: vi.fn(),
      info: vi.fn(async () => null),
      peek: vi.fn(),
      toFileUrl: vi.fn(),
      resolveImage: vi.fn(),
      exportHtml: vi.fn(),
      pathForDroppedFile: vi.fn()
    },
    recovery: {
      write: vi.fn(),
      list: vi.fn(async () => []),
      clear: vi.fn()
    },
    system: {
      setDirty: vi.fn(),
      setWindowTheme: vi.fn(),
      takePendingOpen: vi.fn(async () => null),
      resolveClose: vi.fn(),
      openExternal: vi.fn()
    },
    events: {
      onMenuCommand: vi.fn(),
      onCloseRequest: vi.fn(),
      onOpenPath: vi.fn()
    }
  };
}

describe('renderer application interactions', () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    window.inkstone = createDesktopMock();
    Range.prototype.getClientRects = vi.fn(() => ({
      length: 0,
      item: () => null
    }));
    window.matchMedia = vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }));
  });

  afterEach(() => {
    document.body.innerHTML = '';
    delete window.inkstone;
  });

  it('opens a document when the sidebar Open File button is clicked', async () => {
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open File button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.inkstone.files.recent).toHaveBeenCalled();
    });

    openButton.click();

    await vi.waitFor(() => {
      expect(window.inkstone.files.open).toHaveBeenCalledOnce();
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
      expect(document.querySelector('.cm-content')?.textContent).toContain('已打开文件');
    });
  });

  it('toggles and persists the theme from the header button', async () => {
    await import('../../src/renderer/app.js');
    const themeButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="toggle-theme"]');
      if (!button) throw new Error('Theme button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.inkstone.files.recent).toHaveBeenCalled();
    });

    themeButton.click();

    await vi.waitFor(() => {
      expect(document.querySelector('#app-frame')?.dataset.theme).toBe('dark');
      expect(window.inkstone.system.setWindowTheme).toHaveBeenCalledWith('dark');
    });
  });

  it('uses the same rendered preview for single-pane instant mode', async () => {
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.inkstone.files.recent).toHaveBeenCalled();
    });

    document.querySelector('[data-action="open-document"]').click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
    });

    const editorPane = document.querySelector('#editor-pane');
    const previewPane = document.querySelector('#preview-pane');
    const previewContent = document.querySelector('#preview-content');

    expect(previewPane.hidden).toBe(false);
    expect(editorPane.hidden).toBe(true);
    expect(previewContent.querySelector('h1')?.textContent).toBe('已打开文件');

    document.querySelector('[data-mode="source"]').click();
    expect(previewPane.hidden).toBe(true);
    expect(editorPane.hidden).toBe(false);

    document.querySelector('[data-mode="instant"]').click();
    expect(previewPane.hidden).toBe(false);
    expect(editorPane.hidden).toBe(true);
  });
});
