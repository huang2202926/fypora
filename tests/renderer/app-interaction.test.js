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
      openFolder: vi.fn(async () => null),
      listFolder: vi.fn(async () => null),
      openPath: vi.fn(),
      convertToUtf8: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      recent: vi.fn(async () => []),
      clearRecent: vi.fn(async () => []),
      removeRecent: vi.fn(),
      createInFolder: vi.fn(),
      rename: vi.fn(),
      trash: vi.fn(),
      reveal: vi.fn(),
      revealImage: vi.fn(),
      listFolderFiles: vi.fn(async () => []),
      watchFolder: vi.fn(async () => true),
      unwatchFolder: vi.fn(async () => true),
      info: vi.fn(async () => null),
      peek: vi.fn(),
      toFileUrl: vi.fn(),
      resolveImage: vi.fn(),
      saveClipboardImage: vi.fn(),
      importImage: vi.fn(),
      exportHtml: vi.fn(),
      exportPdf: vi.fn(),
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
      openExternal: vi.fn(),
      fetchImage: vi.fn(),
      editAction: vi.fn(),
      setSpellCheck: vi.fn(async () => true),
      about: vi.fn()
    },
    events: {
      onMenuCommand: vi.fn(),
      onCloseRequest: vi.fn(),
      onOpenPath: vi.fn(),
      onFolderChanged: vi.fn()
    }
  };
}

// Scroll sync geometry used by the split view tests below. One source line is
// 20px tall in the editor and 40px tall in the rendered preview, so an editor
// scrollTop of S always maps to a preview scrollTop of 2 * S, and back.
const editorLineHeight = 20;
const previewLineHeight = 40;
const paneViewportTop = 100;
const sampleParagraphs = 11;
const sampleContent = Array.from(
  { length: sampleParagraphs },
  (_value, index) => `Paragraph ${index + 1}`
).join('\n\n');
const sampleSourceLines = sampleParagraphs * 2 - 1;
const editorScrollHeight = sampleSourceLines * editorLineHeight;
const editorViewportHeight = 200;
const previewScrollHeight = sampleSourceLines * previewLineHeight;
const previewViewportHeight = 300;

function rectangle(top, height) {
  return {
    top,
    bottom: top + height,
    left: 0,
    right: 600,
    x: 0,
    y: top,
    width: 600,
    height,
    toJSON() {
      return {};
    }
  };
}

// jsdom has no layout, so a fake scroller supplies the heights and, when
// `echo` is on, the scroll event a browser fires after a programmatic write.
function createScroller(element, { scrollHeight, clientHeight, echo }) {
  const box = { writes: 0, events: 0, scrollTop: 0 };
  const max = Math.max(0, scrollHeight - clientHeight);

  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    get: () => scrollHeight
  });
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    get: () => clientHeight
  });
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => box.scrollTop,
    set(value) {
      const next = Math.max(0, Math.min(max, Number(value) || 0));
      if (Math.abs(next - box.scrollTop) < 0.01) return;
      box.scrollTop = next;
      box.writes += 1;
      if (echo) element.dispatchEvent(new Event('scroll'));
    }
  });

  element.addEventListener('scroll', () => {
    box.events += 1;
  });

  box.element = element;
  box.dispatch = () => element.dispatchEvent(new Event('scroll'));
  box.userScrollTo = (value) => {
    element.scrollTop = value;
    if (!echo) box.dispatch();
  };
  return box;
}

// Mimics a hidden or fully occluded window: rAF is available and gets asked
// for frames, but its callbacks are never invoked.
function starveFrames(cleanups) {
  const original = {
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame
  };
  const pending = new Map();
  let nextId = 1;
  let requested = 0;

  window.requestAnimationFrame = (callback) => {
    requested += 1;
    const id = nextId++;
    pending.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id) => pending.delete(id);

  cleanups.push(() => {
    window.requestAnimationFrame = original.requestAnimationFrame;
    window.cancelAnimationFrame = original.cancelAnimationFrame;
  });

  return {
    requested: () => requested,
    pending: () => pending.size,
    // Late frames are what a window would replay once it becomes visible.
    release: () => {
      const callbacks = [...pending.values()];
      pending.clear();
      callbacks.forEach((callback) => callback());
      return callbacks.length;
    }
  };
}

// CodeMirror measures nothing in jsdom, so line blocks are described by the
// fixed line height above instead of by the (empty) height map.
async function stubLineGeometry(cleanups) {
  const { EditorView } = await import('@codemirror/view');
  const originalAt = EditorView.prototype.lineBlockAt;
  const originalAtHeight = EditorView.prototype.lineBlockAtHeight;

  const blockInfo = (view, lineNumber) => {
    const line = view.state.doc.line(lineNumber);
    const top = (lineNumber - 1) * editorLineHeight;
    return {
      from: line.from,
      to: line.to,
      top,
      bottom: top + editorLineHeight,
      height: editorLineHeight,
      length: line.length
    };
  };

  EditorView.prototype.lineBlockAt = function lineBlockAt(pos) {
    return blockInfo(this, this.state.doc.lineAt(pos).number);
  };
  EditorView.prototype.lineBlockAtHeight = function lineBlockAtHeight(height) {
    const index = Math.max(
      0,
      Math.min(this.state.doc.lines - 1, Math.floor(height / editorLineHeight))
    );
    return blockInfo(this, index + 1);
  };

  cleanups.push(() => {
    EditorView.prototype.lineBlockAt = originalAt;
    EditorView.prototype.lineBlockAtHeight = originalAtHeight;
  });
}

// Preview blocks are laid out top to bottom in document order, each one owning
// the source lines up to the next block, exactly like the sync code assumes.
function stubPreviewGeometry(cleanups, { pane, content }) {
  const original = Element.prototype.getBoundingClientRect;

  const boxes = () => {
    const children = [...content.children].filter(
      (child) => child.nodeType === 1 && child.dataset.line
    );
    const layout = new Map();
    let y = 0;
    children.forEach((child, index) => {
      const start = Number(child.dataset.line);
      const end =
        index + 1 < children.length
          ? Number(children[index + 1].dataset.line)
          : sampleSourceLines + 1;
      const height = Math.max(1, end - start) * previewLineHeight;
      layout.set(child, rectangle(paneViewportTop + y - pane.scrollTop, height));
      y += height;
    });
    return layout;
  };

  Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (this === pane) {
      return rectangle(paneViewportTop, previewViewportHeight);
    }
    const box = boxes().get(this);
    return box || original.call(this);
  };

  cleanups.push(() => {
    Element.prototype.getBoundingClientRect = original;
  });
}
describe('renderer application interactions', () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    window.fucktypora = createDesktopMock();
    Range.prototype.getClientRects = vi.fn(() => ({
      length: 0,
      item: () => null
    }));
    window.matchMedia = vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }));
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.open = true;
      };
      HTMLDialogElement.prototype.close = function close() {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      };
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    delete window.fucktypora;
  });

  it('opens a document when the sidebar Open File button is clicked', async () => {
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open File button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    openButton.click();

    await vi.waitFor(() => {
      expect(window.fucktypora.files.open).toHaveBeenCalledOnce();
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
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    themeButton.click();

    await vi.waitFor(() => {
      expect(document.querySelector('#app-frame')?.dataset.theme).toBe('dark');
      expect(window.fucktypora.system.setWindowTheme).toHaveBeenCalledWith('dark');
    });
  });

  it('shows the product name in the window header', async () => {
    await import('../../src/renderer/app.js');

    expect(document.querySelector('#app-name')?.textContent).toBe('FuckTypora');
    const brandImage = document.querySelector('.brand-mark img');
    expect(brandImage).not.toBeNull();
    expect(brandImage.getAttribute('alt')).toBe('');
  });

  describe('sidebar panels', () => {
    const filesPanel = () => document.querySelector('#sidebar-panel-files');
    const outlinePanel = () => document.querySelector('#sidebar-panel-outline');
    const outlineTab = () => document.querySelector('[data-sidebar-tab="outline"]');

    it('keeps file actions and the outline in separate tabs', async () => {
      await import('../../src/renderer/app.js');
      await vi.waitFor(() => {
        expect(outlineTab()).toBeTruthy();
      });

      expect(filesPanel().hidden).toBe(false);
      expect(outlinePanel().hidden).toBe(true);
      expect(outlineTab().getAttribute('aria-selected')).toBe('false');

      outlineTab().click();

      expect(filesPanel().hidden).toBe(true);
      expect(outlinePanel().hidden).toBe(false);
      expect(outlineTab().getAttribute('aria-selected')).toBe('true');
      expect(
        document.querySelector('[data-sidebar-tab="files"]').getAttribute('aria-selected')
      ).toBe('false');
      expect(localStorage.getItem('fucktypora-sidebar-tab')).toBe('outline');
    });

    it('restores the saved sidebar tab on startup', async () => {
      localStorage.setItem('fucktypora-sidebar-tab', 'outline');
      await import('../../src/renderer/app.js');

      await vi.waitFor(() => {
        expect(outlinePanel().hidden).toBe(false);
      });
      expect(filesPanel().hidden).toBe(true);
    });

    it('moves between sidebar tabs with the arrow keys', async () => {
      await import('../../src/renderer/app.js');
      const tabList = await vi.waitFor(() => {
        const list = document.querySelector('.sidebar-tabs');
        if (!list) throw new Error('Sidebar tabs not mounted');
        return list;
      });

      tabList.querySelector('[data-sidebar-tab="files"]').focus();
      tabList.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
      );

      expect(outlinePanel().hidden).toBe(false);
      expect(document.activeElement).toBe(outlineTab());
      expect(outlineTab().tabIndex).toBe(0);
      expect(
        tabList.querySelector('[data-sidebar-tab="files"]').tabIndex
      ).toBe(-1);
    });

    it('counts the headings of the open document in the outline tab', async () => {
      await import('../../src/renderer/app.js');
      await vi.waitFor(() => {
        expect(document.querySelector('[data-action="open-document"]')).toBeTruthy();
      });

      document.querySelector('[data-action="open-document"]').click();
      await vi.waitFor(() => {
        expect(window.fucktypora.files.open).toHaveBeenCalledOnce();
      });

      outlineTab().click();
      await vi.waitFor(() => {
        expect(document.querySelector('#outline-count').textContent).toBe('1');
      });
      expect(
        document.querySelector('.outline-item')?.textContent
      ).toContain('已打开文件');
    });
  });

  it('opens the about dialog from the command palette', async () => {
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(document.querySelector('[data-action="open-palette"]')).toBeTruthy();
    });

    // jsdom ships no <dialog> modal methods; the palette only needs them to flip open.
    const palette = document.querySelector('#command-palette');
    palette.showModal = vi.fn(() => {
      palette.open = true;
    });
    palette.close = vi.fn(() => {
      palette.open = false;
    });

    document.querySelector('[data-action="open-palette"]').click();
    const aboutItem = await vi.waitFor(() => {
      const item = document.querySelector('[data-command-id="show-about"]');
      if (!item) throw new Error('About command not listed');
      return item;
    });

    aboutItem.click();

    await vi.waitFor(() => {
      expect(window.fucktypora.system.about).toHaveBeenCalledOnce();
    });
  });

  it('keeps instant mode editable and renders the preview in split view', async () => {
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    document.querySelector('[data-action="open-document"]').click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
    });

    const editorPane = document.querySelector('#editor-pane');
    const previewPane = document.querySelector('#preview-pane');
    const editorContent = document.querySelector('.cm-content');
    const preview = document.querySelector('#preview-content');

    expect(editorPane.hidden).toBe(false);
    expect(previewPane.hidden).toBe(true);
    // Instant mode opens as a read-only rendered preview until double-clicked.
    expect(editorContent?.getAttribute('contenteditable')).toBe('false');
    expect(editorContent?.textContent).toContain('已打开文件');

    document.querySelector('[data-mode="split"]').click();
    expect(editorPane.hidden).toBe(false);
    expect(previewPane.hidden).toBe(false);
    expect(editorContent?.getAttribute('contenteditable')).toBe('true');
    // The left pane stays plain source, the right pane is rendered HTML.
    expect(editorContent?.textContent).toContain('# 已打开文件');
    expect(preview.querySelector('h1')?.textContent).toBe('已打开文件');
    expect(preview.firstElementChild?.dataset.line).toBe('1');

    document.querySelector('[data-mode="source"]').click();
    expect(previewPane.hidden).toBe(true);
    expect(editorPane.hidden).toBe(false);
    expect(editorContent?.getAttribute('contenteditable')).toBe('true');

    document.querySelector('[data-mode="instant"]').click();
    expect(previewPane.hidden).toBe(true);
    expect(editorPane.hidden).toBe(false);
    expect(editorContent?.getAttribute('contenteditable')).toBe('false');
  });

  it('enters instant editing on double-click at the clicked position and exits on Escape', async () => {
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
    });

    const content = document.querySelector('.cm-content');
    const hint = document.querySelector('#editing-hint');
    expect(content.getAttribute('contenteditable')).toBe('false');
    expect(hint?.textContent).toBe('双击正文编辑');

    // Single click stays read-only.
    content.click();
    expect(content.getAttribute('contenteditable')).toBe('false');

    const { EditorView } = await import('@codemirror/view');
    const originalPosAtCoords = EditorView.prototype.posAtCoords;
    EditorView.prototype.posAtCoords = () => 4;
    try {
      content.dispatchEvent(
        new MouseEvent('dblclick', {
          bubbles: true,
          cancelable: true,
          clientX: 12,
          clientY: 16
        })
      );
      expect(content.getAttribute('contenteditable')).toBe('true');
      expect(hint?.textContent).toBe('编辑中 · Esc 退出');
      expect(document.querySelector('#cursor-position')?.textContent).toContain(
        '第 5 列'
      );

      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          bubbles: true,
          cancelable: true
        })
      );
      expect(content.getAttribute('contenteditable')).toBe('false');
      expect(hint?.textContent).toBe('双击正文编辑');
    } finally {
      EditorView.prototype.posAtCoords = originalPosAtCoords;
    }
  });

  it('toggles between instant and source modes from the Typora bottom-left switch', async () => {
    await import('../../src/renderer/app.js');
    const sourceToggle = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="toggle-source-mode"]');
      if (!button) throw new Error('Source mode toggle not mounted');
      return button;
    });

    expect(document.querySelector('#app-frame')?.dataset.mode).toBe('instant');
    expect(sourceToggle.getAttribute('aria-pressed')).toBe('false');

    sourceToggle.click();
    expect(document.querySelector('#app-frame')?.dataset.mode).toBe('source');
    expect(sourceToggle.getAttribute('aria-pressed')).toBe('true');

    sourceToggle.click();
    expect(document.querySelector('#app-frame')?.dataset.mode).toBe('instant');
    expect(sourceToggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('jumps the editor and active outline when a heading is clicked', async () => {
    window.fucktypora.files.open = vi.fn(async () => ({
      path: 'C:\\notes\\sections.md',
      name: 'sections.md',
      content: '# 第一节\n\n正文\n\n## 第二节\n\n更多正文',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 10
    }));

    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    document.querySelector('[data-action="open-document"]').click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('sections.md');
    });

    const outlineButtons = await vi.waitFor(() => {
      const buttons = [...document.querySelectorAll('.outline-item')];
      if (buttons.length !== 2) throw new Error('Outline is not ready');
      return buttons;
    });

    outlineButtons[1].click();

    await vi.waitFor(() => {
      expect(document.querySelector('#cursor-position')?.textContent).toBe(
        '第 5 行，第 1 列'
      );
      expect(outlineButtons[1].classList.contains('is-active')).toBe(true);
    });
  });

  it('resizes the sidebar by pointer and keyboard, then persists its width', async () => {
    localStorage.setItem('fucktypora-sidebar-width', '320');
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    const frame = document.querySelector('#app-frame');
    const divider = document.querySelector('#sidebar-divider');
    expect(divider).toBeTruthy();
    expect(frame.style.getPropertyValue('--sidebar-width')).toBe('320px');

    frame.getBoundingClientRect = vi.fn(() => ({
      left: 0,
      right: 1200,
      top: 0,
      bottom: 800,
      width: 1200,
      height: 800,
      x: 0,
      y: 0,
      toJSON() {}
    }));
    divider.setPointerCapture = vi.fn();
    divider.releasePointerCapture = vi.fn();

    divider.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, clientX: 320 })
    );
    divider.dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX: 364 })
    );
    expect(frame.style.getPropertyValue('--sidebar-width')).toBe('364px');

    divider.dispatchEvent(
      new MouseEvent('pointerup', { bubbles: true, clientX: 364 })
    );
    expect(localStorage.getItem('fucktypora-sidebar-width')).toBe('364');

    divider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
    );
    expect(frame.style.getPropertyValue('--sidebar-width')).toBe('372px');
    expect(localStorage.getItem('fucktypora-sidebar-width')).toBe('372');

    document.querySelector('[data-action="toggle-sidebar"]').click();
    expect(divider.hidden).toBe(true);
  });

  describe('split view scroll sync', () => {
    const cleanups = [];

    afterEach(() => {
      while (cleanups.length) cleanups.pop()();
    });

    // Opens a document, gives both panes a scrollable box, and leaves the app
    // with requestAnimationFrame starved, as it is in a hidden window.
    async function mountSplitView({ echo = true } = {}) {
      const frames = starveFrames(cleanups);
      window.fucktypora.files.open = vi.fn(async () => ({
        path: 'C:\\notes\\sync.md',
        name: 'sync.md',
        content: sampleContent,
        encoding: 'utf8',
        bom: false,
        mtimeMs: 10
      }));

      await import('../../src/renderer/app.js');
      await vi.waitFor(() => {
        expect(window.fucktypora.files.recent).toHaveBeenCalled();
      });

      document.querySelector('[data-action="open-document"]').click();
      await vi.waitFor(() => {
        expect(document.querySelector('#document-title')?.textContent).toBe('sync.md');
      });

      const scrollerElement = document.querySelector('.cm-scroller');
      const previewElement = document.querySelector('#preview-content');
      // Padding would shift both mappings; pin it instead of guessing the CSS.
      scrollerElement.style.paddingTop = '0px';
      previewElement.style.paddingTop = '0px';

      const scroller = createScroller(scrollerElement, {
        scrollHeight: editorScrollHeight,
        clientHeight: editorViewportHeight,
        echo
      });
      const pane = createScroller(document.querySelector('#preview-pane'), {
        scrollHeight: previewScrollHeight,
        clientHeight: previewViewportHeight,
        echo
      });

      await stubLineGeometry(cleanups);
      stubPreviewGeometry(cleanups, { pane: pane.element, content: previewElement });

      return {
        frames,
        scroller,
        pane,
        settle: () => new Promise((resolve) => window.setTimeout(resolve, 80)),
        enterSplit: () => document.querySelector('[data-mode="split"]').click()
      };
    }

    it('syncs the preview from the editor while frames are starved', async () => {
      const view = await mountSplitView();
      view.enterSplit();

      view.scroller.userScrollTo(100);

      await vi.waitFor(() => {
        expect(view.pane.scrollTop).toBe(200);
      });
      expect(view.frames.requested()).toBeGreaterThan(0);
      // Whatever frame the starved rAF still holds must be harmless once the
      // window becomes visible again: the callback runs once and reads live
      // positions, so replaying it may not move anything a second time.
      const writes = view.pane.writes;
      view.frames.release();
      await view.settle();
      expect(view.pane.writes).toBe(writes);
      expect(view.pane.scrollTop).toBe(200);
    });

    it('syncs the editor from the preview while frames are starved', async () => {
      const view = await mountSplitView();
      view.enterSplit();

      view.pane.userScrollTo(120);

      await vi.waitFor(() => {
        expect(view.scroller.scrollTop).toBe(60);
      });
      expect(view.frames.requested()).toBeGreaterThan(0);
      const writes = view.scroller.writes;
      view.frames.release();
      await view.settle();
      expect(view.scroller.writes).toBe(writes);
      expect(view.pane.scrollTop).toBe(120);
    });

    it('places the preview when split mode is entered, without waiting for a frame', async () => {
      const view = await mountSplitView();

      view.scroller.userScrollTo(100);
      expect(view.pane.scrollTop).toBe(0);

      view.enterSplit();

      expect(view.pane.scrollTop).toBe(200);
      expect(
        document.querySelectorAll('#preview-content [data-line]').length
      ).toBe(sampleParagraphs);

      document.querySelector('[data-mode="source"]').click();
      view.enterSplit();
      expect(view.pane.scrollTop).toBe(200);
    });

    it('converges instead of echoing between the panes while scrolling', async () => {
      const view = await mountSplitView();
      view.enterSplit();

      view.scroller.userScrollTo(100);
      await vi.waitFor(() => {
        expect(view.pane.scrollTop).toBe(200);
      });

      view.pane.userScrollTo(40);
      await vi.waitFor(() => {
        expect(view.scroller.scrollTop).toBe(20);
      });

      view.scroller.userScrollTo(100);
      await vi.waitFor(() => {
        expect(view.pane.scrollTop).toBe(200);
      });

      // A scroll that lands where the sync already put it is a no-op.
      view.pane.userScrollTo(200);
      await view.settle();

      expect(view.scroller.scrollTop).toBe(100);
      expect(view.pane.scrollTop).toBe(200);
      expect(view.scroller.writes).toBe(3);
      expect(view.pane.writes).toBe(3);
      expect(view.scroller.events).toBe(3);
      expect(view.pane.events).toBe(3);
    });

    it('releases a stale echo guard instead of swallowing the next scroll', async () => {
      // echo: false models a hidden window that drops the event following a
      // programmatic write, leaving the guard armed behind.
      const view = await mountSplitView({ echo: false });
      view.enterSplit();

      view.scroller.userScrollTo(100);
      await vi.waitFor(() => {
        expect(view.pane.scrollTop).toBe(200);
      });
      const paneWrites = view.pane.writes;

      // A late echo of our own write must not move the editor.
      view.pane.dispatch();
      await view.settle();
      expect(view.scroller.scrollTop).toBe(100);

      view.pane.userScrollTo(240);
      await vi.waitFor(() => {
        expect(view.scroller.scrollTop).toBe(120);
      });

      // Back to the position the guard was armed at: still a real scroll.
      view.pane.userScrollTo(200);
      await vi.waitFor(() => {
        expect(view.scroller.scrollTop).toBe(100);
      });
      // Only the two user scrolls touched the pane, so nothing echoed back.
      expect(view.pane.writes).toBe(paneWrites + 2);
    });
  });
  it('navigates the command palette with the arrow keys', async () => {
    await import('../../src/renderer/app.js');
    const paletteButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-palette"]');
      if (!button) throw new Error('Palette button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    paletteButton.click();
    const input = await vi.waitFor(() => {
      const element = document.querySelector('#command-input');
      if (!element) throw new Error('Command input not mounted');
      return element;
    });
    const items = () =>
      [...document.querySelectorAll('#command-list [data-command-id]')];
    await vi.waitFor(() => expect(items().length).toBeGreaterThan(1));
    expect(items()[0].classList.contains('is-selected')).toBe(true);

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    );
    expect(items()[1].classList.contains('is-selected')).toBe(true);

    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );
    await vi.waitFor(() => {
      expect(window.fucktypora.files.open).toHaveBeenCalledOnce();
    });
  });

  it('toggles a task checkbox from the rendered split preview', async () => {
    window.fucktypora.files.open.mockResolvedValue({
      path: 'C:\\notes\\tasks.md',
      name: 'tasks.md',
      content: '- [ ] 任务',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 10
    });
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open File button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.cm-content')?.textContent).toContain('任务');
    });

    document.querySelector('[data-mode="split"]')?.click();
    const checkbox = await vi.waitFor(() => {
      const element = document.querySelector('#preview-content input.task-list-checkbox');
      if (!element) throw new Error('Preview checkbox not rendered');
      return element;
    });
    expect(checkbox.disabled).toBe(false);

    checkbox.click();

    await vi.waitFor(() => {
      expect(document.querySelector('.cm-content')?.textContent).toContain(
        '- [x] 任务'
      );
    });
  });

  it('saves a pasted image into assets and inserts Markdown', async () => {
    window.fucktypora.files.saveAs.mockResolvedValue({
      path: 'C:\\notes\\note.md',
      name: 'note.md',
      content: '',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 20
    });
    window.fucktypora.files.saveClipboardImage.mockResolvedValue({
      path: 'C:\\notes\\assets\\image-1.png',
      markdownPath: 'assets/image-1.png'
    });
    await import('../../src/renderer/app.js');
    const content = await vi.waitFor(() => {
      const element = document.querySelector('.cm-content');
      if (!element) throw new Error('Editor not mounted');
      return element;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: {
        items: [{ kind: 'file', type: 'image/png' }],
        getData: () => ''
      }
    });
    content.dispatchEvent(paste);

    const promptTitle = await vi.waitFor(() => {
      const title = document.querySelector('#decision-title');
      if (!document.querySelector('#decision-dialog')?.open) {
        throw new Error('Save explanation dialog not opened');
      }
      return title;
    });
    expect(promptTitle.textContent).toBe('需要先保存文档');
    expect(window.fucktypora.files.saveAs).not.toHaveBeenCalled();
    document.querySelector('[data-decision="save"]').click();

    await vi.waitFor(() => {
      expect(window.fucktypora.files.saveClipboardImage).toHaveBeenCalledWith(
        'C:\\notes\\note.md'
      );
      expect(document.querySelector('.cm-md-image img')?.alt).toBe('粘贴的图片');
      expect(document.querySelector('.cm-content')?.getAttribute('contenteditable')).toBe(
        'false'
      );
    });
  });

  it('imports a dropped image instead of trying to open it as a document', async () => {
    window.fucktypora.files.saveAs.mockResolvedValue({
      path: 'C:\\notes\\note.md',
      name: 'note.md',
      content: '',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 20
    });
    window.fucktypora.files.pathForDroppedFile.mockReturnValue(
      'C:\\photos\\photo.png'
    );
    window.fucktypora.files.importImage.mockResolvedValue({
      path: 'C:\\notes\\assets\\image-photo.png',
      markdownPath: 'assets/image-photo.png'
    });
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', {
      type: 'image/png'
    });
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [file], types: ['Files'] }
    });
    window.dispatchEvent(drop);

    await vi.waitFor(() => {
      if (!document.querySelector('#decision-dialog')?.open) {
        throw new Error('Save explanation dialog not opened');
      }
    });
    expect(document.querySelector('#decision-title')?.textContent).toBe('需要先保存文档');
    document.querySelector('[data-decision="save"]').click();

    await vi.waitFor(() => {
      expect(window.fucktypora.files.importImage).toHaveBeenCalledWith(
        'C:\\notes\\note.md',
        'C:\\photos\\photo.png'
      );
      expect(document.querySelector('.cm-md-image img')?.alt).toBe('photo');
    });
  });

  it('jumps to an in-document anchor instead of opening it externally', async () => {
    window.fucktypora.files.open.mockResolvedValue({
      path: 'C:\\notes\\anchors.md',
      name: 'anchors.md',
      content: '# 第一节\n\n[跳到第二节](#第二节)\n\n## 第二节',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 10
    });
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      await import('../../src/renderer/app.js');
      const openButton = await vi.waitFor(() => {
        const button = document.querySelector('[data-action="open-document"]');
        if (!button) throw new Error('Open File button not mounted');
        return button;
      });
      await vi.waitFor(() => {
        expect(window.fucktypora.files.recent).toHaveBeenCalled();
      });
      openButton.click();
      await vi.waitFor(() => {
        expect(document.querySelector('.cm-content')?.textContent).toContain('第一节');
      });

      document.querySelector('[data-mode="split"]')?.click();
      const link = await vi.waitFor(() => {
        const element = [...document.querySelectorAll('#preview-content a[href^="#"]')]
          .find((anchor) =>
            decodeURIComponent(anchor.getAttribute('href')).includes('第二节')
          );
        if (!element) throw new Error('Anchor link not rendered');
        return element;
      });
      expect(
        document.querySelector('#preview-content h2#第二节')
      ).not.toBeNull();

      link.click();

      expect(window.fucktypora.system.openExternal).not.toHaveBeenCalled();
      expect(scrollIntoView).toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it('tells the reader when a large document disables instant rendering', async () => {
    const content = Array.from(
      { length: 5001 },
      (_value, index) => `line ${index + 1}`
    ).join('\n');
    window.fucktypora.files.open.mockResolvedValue({
      path: 'C:\\notes\\large.txt',
      name: 'large.txt',
      content,
      encoding: 'utf8',
      bom: false,
      mtimeMs: 10
    });
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open File button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    openButton.click();

    await vi.waitFor(
      () => {
        expect(document.querySelector('#banner-stack')?.textContent).toContain(
          '即时渲染已暂时关闭'
        );
      },
      { timeout: 4000 }
    );
  });

  it('applies and persists appearance preferences', async () => {
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    document.querySelector('[data-action="open-palette"]').click();
    const preferenceCommand = await vi.waitFor(() => {
      const button = document.querySelector('[data-command-id="preferences"]');
      if (!button) throw new Error('Preferences command not listed');
      return button;
    });
    preferenceCommand.click();

    const dialog = await vi.waitFor(() => {
      const element = document.querySelector('#preferences-dialog');
      if (!element?.open) throw new Error('Preferences dialog did not open');
      return element;
    });
    document.querySelector('#pref-font-size').value = '20';
    document.querySelector('#pref-measure').value = '820';
    document.querySelector('#pref-font').value = 'sans';
    dialog.querySelector('form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );

    expect(
      document.documentElement.style.getPropertyValue(
        '--fucktypora-editor-font-size'
      )
    ).toBe('20px');
    expect(
      document.documentElement.style.getPropertyValue(
        '--fucktypora-editor-measure'
      )
    ).toBe('820px');
    expect(JSON.parse(localStorage.getItem('fucktypora-preferences'))).toEqual({
      fontSize: 20,
      measure: 820,
      font: 'sans'
    });
  });

  it('asks before overwriting a file changed on disk and retries with force', async () => {
    window.fucktypora.files.save
      .mockRejectedValueOnce(
        new Error(
          `Error invoking remote method 'file:save': Error: FT_STALE_FILE: changed`
        )
      )
      .mockResolvedValueOnce({
        path: 'C:\\notes\\opened.md',
        name: 'opened.md',
        content: '# 已打开文件',
        encoding: 'utf8',
        bom: false,
        mtimeMs: 30
      });
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
    });

    document.querySelector('[data-action="open-palette"]').click();
    const saveCommand = await vi.waitFor(() => {
      const button = document.querySelector('[data-command-id="save-document"]');
      if (!button) throw new Error('Save command not listed');
      return button;
    });
    saveCommand.click();

    await vi.waitFor(() => {
      expect(window.fucktypora.files.save).toHaveBeenCalledTimes(1);
    });
    const stalePrompt = await vi.waitFor(() => {
      const title = document.querySelector('#decision-title');
      if (!title?.textContent.includes('磁盘上的文件已改变')) {
        throw new Error('Stale prompt not shown');
      }
      return title;
    });
    expect(stalePrompt).not.toBeNull();

    document.querySelector('[data-decision="save"]').click();

    await vi.waitFor(() => {
      expect(window.fucktypora.files.save).toHaveBeenCalledTimes(2);
    });
    expect(window.fucktypora.files.save.mock.calls[1][0]).toMatchObject({
      path: 'C:\\notes\\opened.md',
      force: true
    });
  });

  it('restores the recovery draft selected in the banner', async () => {
    const now = Date.now();
    window.fucktypora.recovery.list.mockResolvedValue([
      { id: 'draft-a', title: '草稿 A', path: '', content: '# A', updatedAt: now },
      {
        id: 'draft-b',
        title: '草稿 B',
        path: '',
        content: '# B',
        updatedAt: now - 1000
      }
    ]);
    await import('../../src/renderer/app.js');
    const select = await vi.waitFor(() => {
      const element = document.querySelector('#recovery-select');
      if (!element) throw new Error('Recovery selector not rendered');
      return element;
    });
    expect(select.options).toHaveLength(2);

    select.value = '1';
    document.querySelector('[data-action="restore-recovery"]').click();

    await vi.waitFor(() => {
      expect(document.querySelector('.cm-content')?.textContent).toContain('B');
    });
    // Only one draft remains, so the selector collapses back to a plain banner.
    expect(document.querySelector('#recovery-select')).toBeNull();
    expect(document.querySelector('#banner-stack')?.textContent).toContain(
      '发现上次未正常保存的草稿'
    );
  });

  it('opens a Typora-style context menu on right-click and supports Ctrl+Click on links', async () => {
    window.fucktypora.files.open = vi.fn(async () => ({
      path: 'C:\\notes\\links.md',
      name: 'links.md',
      content: '访问 [官网](https://example.com)\n\n正文',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 10
    }));
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('links.md');
    });

    const link = await vi.waitFor(() => {
      const el = document.querySelector('.cm-md-link[data-link-href]');
      if (!el) throw new Error('Link mark not rendered');
      return el;
    });
    link.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
    );
    await vi.waitFor(() => {
      expect(window.fucktypora.system.openExternal).toHaveBeenCalledWith(
        'https://example.com'
      );
    });

    const editorPane = document.querySelector('#editor-pane');
    editorPane.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 160
      })
    );
    const menu = document.querySelector('#editor-context-menu');
    expect(menu.hidden).toBe(false);
    const boldItem = menu.querySelector('[data-context-command="bold"]');
    expect(boldItem).not.toBeNull();
    boldItem.click();
    expect(menu.hidden).toBe(true);
  });

  it('lists folder files in the sidebar and highlights the open document', async () => {
    window.fucktypora.files.openFolder.mockResolvedValue({
      folderPath: 'C:\\notes',
      folderName: 'notes',
      entries: [
        { name: 'sub', path: 'C:\\notes\\sub', isDirectory: true },
        { name: 'opened.md', path: 'C:\\notes\\opened.md', isDirectory: false }
      ]
    });
    await import('../../src/renderer/app.js');
    const folderButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-folder"]');
      if (!button) throw new Error('Open folder button not mounted');
      return button;
    });

    folderButton.click();

    await vi.waitFor(() => {
      expect(document.querySelector('#folder-section')?.hidden).toBe(false);
    });
    expect(document.querySelector('#folder-heading')?.textContent).toBe('notes');
    const items = [...document.querySelectorAll('.folder-item')];
    expect(items.map((node) => node.textContent.trim())).toEqual(['sub', 'opened.md']);
  });

  it('renders Chinese labels in the search and replace panel', async () => {
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    // Switch to an editable mode so Replace controls are rendered too.
    document.querySelector('[data-mode="source"]').click();
    document.querySelector('[data-action="open-palette"]').click();
    const findCommand = await vi.waitFor(() => {
      const button = document.querySelector('[data-command-id="find"]');
      if (!button) throw new Error('Find command not listed');
      return button;
    });
    findCommand.click();

    const searchPanel = await vi.waitFor(() => {
      const panel = document.querySelector('.cm-search');
      if (!panel) throw new Error('Search panel not opened');
      return panel;
    });
    expect(searchPanel.querySelector('input[name="search"]')?.getAttribute('placeholder')).toBe('查找');
    expect(searchPanel.querySelector('input[name="replace"]')?.getAttribute('placeholder')).toBe('替换');
    expect(searchPanel.querySelector('button[name="next"]')?.textContent).toBe('下一个');
    expect(searchPanel.querySelector('button[name="replaceAll"]')?.textContent).toBe('全部替换');
    expect(searchPanel.textContent).toContain('区分大小写');
  });

  it('previews appearance preferences live and reverts them on cancel', async () => {
    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    expect(
      document.documentElement.style.getPropertyValue('--fucktypora-editor-measure')
    ).toBe('860px');

    document.querySelector('[data-action="open-palette"]').click();
    const preferenceCommand = await vi.waitFor(() => {
      const button = document.querySelector('[data-command-id="preferences"]');
      if (!button) throw new Error('Preferences command not listed');
      return button;
    });
    preferenceCommand.click();

    await vi.waitFor(() => {
      if (!document.querySelector('#preferences-dialog')?.open) {
        throw new Error('Preferences dialog not opened');
      }
    });

    const fontSizeInput = document.querySelector('#pref-font-size');
    const measureInput = document.querySelector('#pref-measure');
    fontSizeInput.value = '22';
    fontSizeInput.dispatchEvent(new Event('input', { bubbles: true }));
    measureInput.value = '1040';
    measureInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(
      document.documentElement.style.getPropertyValue('--fucktypora-editor-font-size')
    ).toBe('22px');
    expect(
      document.documentElement.style.getPropertyValue('--fucktypora-editor-measure')
    ).toBe('1040px');
    expect(document.querySelector('#pref-font-size-value')?.textContent).toBe('22px');
    expect(document.querySelector('#pref-measure-value')?.textContent).toBe('1040px');

    document.querySelector('[data-pref-action="cancel"]').click();

    expect(
      document.documentElement.style.getPropertyValue('--fucktypora-editor-font-size')
    ).toBe('16px');
    expect(
      document.documentElement.style.getPropertyValue('--fucktypora-editor-measure')
    ).toBe('860px');
  });

  it('silently reloads clean external changes and warns on dirty conflicts', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.fucktypora.files.info.mockResolvedValue({
      path: 'C:\\notes\\opened.md',
      name: 'opened.md',
      size: 20,
      mtimeMs: 10
    });
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
    });

    window.fucktypora.files.info.mockResolvedValue({
      path: 'C:\\notes\\opened.md',
      name: 'opened.md',
      size: 30,
      mtimeMs: 25
    });
    window.fucktypora.files.peek.mockResolvedValue({
      path: 'C:\\notes\\opened.md',
      name: 'opened.md',
      content: '# 磁盘外部更新',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 25
    });

    await vi.advanceTimersByTimeAsync(3100);

    await vi.waitFor(() => {
      expect(document.querySelector('.cm-content')?.textContent).toContain('磁盘外部更新');
    });
    expect(document.querySelector('.banner-external')).toBeNull();
    expect(document.querySelector('#status-message')?.textContent).toContain('自动重新载入');

    // Now simulate a local edit so the document becomes dirty before the next external change.
    document.querySelector('[data-action="open-palette"]').click();
    const boldCommand = await vi.waitFor(() => {
      const button = document.querySelector('[data-command-id="bold"]');
      if (!button) throw new Error('Bold command not listed');
      return button;
    });
    boldCommand.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#save-state')?.textContent).toBe('未保存');
    });

    window.fucktypora.files.info.mockResolvedValue({
      path: 'C:\\notes\\opened.md',
      name: 'opened.md',
      size: 40,
      mtimeMs: 40
    });
    window.fucktypora.files.peek.mockResolvedValue({
      path: 'C:\\notes\\opened.md',
      name: 'opened.md',
      content: '# 磁盘再次更新',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 40
    });

    await vi.advanceTimersByTimeAsync(3100);

    await vi.waitFor(() => {
      expect(document.querySelector('.banner-external')).not.toBeNull();
    });
  });

  it('shows a deleted-file banner and marks title when the file vanishes on disk', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.fucktypora.files.info.mockResolvedValue({
      path: 'C:\\notes\\opened.md',
      name: 'opened.md',
      size: 20,
      mtimeMs: 10
    });
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
    });

    window.fucktypora.files.info.mockResolvedValue(null);
    await vi.advanceTimersByTimeAsync(3100);

    await vi.waitFor(() => {
      expect(document.querySelector('.banner-deleted')).not.toBeNull();
    });
    expect(
      document.querySelector('#document-title')?.classList.contains('is-deleted')
    ).toBe(true);
    expect(
      document.querySelector('[data-action="save-as-deleted"]')?.textContent
    ).toBe('另存为');
  });

  it('displays selection word and character counts in the status bar', async () => {
    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('opened.md');
    });

    const selectionCount = document.querySelector('#selection-count');
    expect(selectionCount?.hidden).toBe(true);

    document.querySelector('[data-action="open-palette"]').click();
    const selectLineCommand = await vi.waitFor(() => {
      const button = document.querySelector('[data-command-id="select-line"]');
      if (!button) throw new Error('Select line command not listed');
      return button;
    });
    selectLineCommand.click();

    await vi.waitFor(() => {
      expect(selectionCount?.hidden).toBe(false);
    });
    expect(selectionCount?.textContent).toMatch(/^已选 \d+ 字词 · \d+ 字符$/);
  });

  it('opens multiple documents as tabs and preserves unsaved edits across switches', async () => {
    window.fucktypora.files.open
      .mockResolvedValueOnce({
        path: 'C:\\notes\\first.md',
        name: 'first.md',
        content: '# 第一篇',
        encoding: 'utf8',
        bom: false,
        mtimeMs: 10
      })
      .mockResolvedValueOnce({
        path: 'C:\\notes\\second.md',
        name: 'second.md',
        content: '# 第二篇',
        encoding: 'utf8',
        bom: false,
        mtimeMs: 20
      });

    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-document"]');
      if (!button) throw new Error('Open button not mounted');
      return button;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('first.md');
    });

    // Make tab 1 dirty before opening tab 2.
    document.querySelector('[data-action="open-palette"]').click();
    const boldCmd = await vi.waitFor(() => {
      const btn = document.querySelector('[data-command-id="bold"]');
      if (!btn) throw new Error('Bold not listed');
      return btn;
    });
    boldCmd.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#save-state')?.textContent).toBe('未保存');
    });

    // Opening a second file creates a tab without prompting to save tab 1.
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('second.md');
    });
    expect(document.querySelector('#decision-dialog')?.open).toBeFalsy();

    const tabBar = document.querySelector('#tab-bar');
    expect(tabBar?.hidden).toBe(false);
    const tabButtons = [...tabBar.querySelectorAll('[data-tab-id]')];
    expect(tabButtons.map((b) => b.querySelector('.tab-title')?.textContent)).toEqual([
      'first.md',
      'second.md'
    ]);

    tabButtons[0].click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('first.md');
    });
    expect(document.querySelector('.cm-md-strong')?.textContent).toBe('粗体');
    expect(document.querySelector('.cm-content')?.textContent).toContain('粗体');

    // Closing dirty tab prompts the decision dialog.
    tabBar.querySelector('[data-close-tab]')?.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#decision-dialog')?.open).toBe(true);
    });
    document.querySelector('[data-decision="discard"]').click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('second.md');
    });
    expect(tabBar.hidden).toBe(true);
  });

  it('supports Ctrl+P quick open, pinyin command matching, @ heading jump, and : line jump', async () => {
    window.fucktypora.files.recent.mockResolvedValue([
      { name: 'notes.md', path: 'C:\\work\\notes.md', openedAt: Date.now() }
    ]);
    window.fucktypora.files.openPath.mockResolvedValue({
      path: 'C:\\work\\notes.md',
      name: 'notes.md',
      content: '# 开头\n\n第3行内容\n\n## 目标章节',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 10
    });

    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    // Quick Open via Ctrl+P
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', ctrlKey: true, bubbles: true })
    );
    const quickOpenItem = await vi.waitFor(() => {
      const el = [...document.querySelectorAll('[data-quick-open-path]')].find(
        (node) => node.dataset.quickOpenPath === 'C:\\work\\notes.md'
      );
      if (!el) throw new Error('Quick open entry not rendered');
      return el;
    });
    quickOpenItem.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('notes.md');
    });

    // Pinyin fuzzy search in command palette ("jc" -> 加粗)
    document.querySelector('[data-action="open-palette"]').click();
    const commandInput = document.querySelector('#command-input');
    commandInput.value = 'jc';
    commandInput.dispatchEvent(new Event('input', { bubbles: true }));
    expect(
      document.querySelector('[data-command-id="bold"]')?.textContent
    ).toContain('加粗');

    // @ heading jump
    commandInput.value = '@目标';
    commandInput.dispatchEvent(new Event('input', { bubbles: true }));
    const headingItem = document.querySelector('[data-palette-line="5"]');
    expect(headingItem?.textContent).toContain('目标章节');
    headingItem.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#cursor-position')?.textContent).toContain('第 5 行');
    });

    // : line jump
    document.querySelector('[data-action="open-palette"]').click();
    commandInput.value = ':3';
    commandInput.dispatchEvent(new Event('input', { bubbles: true }));
    const lineItem = document.querySelector('[data-palette-line="3"]');
    expect(lineItem).not.toBeNull();
    lineItem.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#cursor-position')?.textContent).toContain('第 3 行');
    });
  });

  it('filters and collapses outline headings and shows reading time', async () => {
    window.fucktypora.files.open.mockResolvedValue({
      path: 'C:\\notes\\outline.md',
      name: 'outline.md',
      content: '# 第一章\n\n## 子节一\n\n## 子节二\n\n# 第二章',
      encoding: 'utf8',
      bom: false,
      mtimeMs: 10
    });

    await import('../../src/renderer/app.js');
    const openButton = await vi.waitFor(() => {
      const btn = document.querySelector('[data-action="open-document"]');
      if (!btn) throw new Error('Open button missing');
      return btn;
    });
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });
    openButton.click();
    await vi.waitFor(() => {
      expect(document.querySelector('#document-title')?.textContent).toBe('outline.md');
    });

    expect(document.querySelector('#reading-time')?.hidden).toBe(false);
    expect(document.querySelector('#reading-time')?.textContent).toBe('约 1 分钟阅读');

    document.querySelector('[data-sidebar-tab="outline"]').click();
    expect(document.querySelectorAll('.outline-item')).toHaveLength(4);

    // Collapse Chapter 1
    document.querySelector('[data-outline-toggle="1"]').click();
    expect(
      [...document.querySelectorAll('.outline-item')].map((el) => el.textContent)
    ).toEqual(['第一章', '第二章']);

    // Filter outline
    const outlineFilter = document.querySelector('#outline-filter');
    outlineFilter.value = '子节二';
    outlineFilter.dispatchEvent(new Event('input', { bubbles: true }));
    expect(
      [...document.querySelectorAll('.outline-item')].map((el) => el.textContent)
    ).toEqual(['子节二']);
  });

  it('expands subdirectories in folder tree and filters files', async () => {
    window.fucktypora.files.openFolder.mockResolvedValue({
      folderPath: 'C:\\notes',
      folderName: 'notes',
      entries: [
        { name: 'sub', path: 'C:\\notes\\sub', isDirectory: true },
        { name: 'root.md', path: 'C:\\notes\\root.md', isDirectory: false }
      ]
    });
    window.fucktypora.files.listFolder.mockResolvedValue({
      folderPath: 'C:\\notes\\sub',
      folderName: 'sub',
      entries: [
        { name: 'child.md', path: 'C:\\notes\\sub\\child.md', isDirectory: false }
      ]
    });

    await import('../../src/renderer/app.js');
    const folderButton = await vi.waitFor(() => {
      const button = document.querySelector('[data-action="open-folder"]');
      if (!button) throw new Error('Open folder button missing');
      return button;
    });
    const findFolderItem = (targetPath) =>
      [...document.querySelectorAll('[data-folder-path]')].find(
        (node) => node.dataset.folderPath === targetPath
      ) ?? null;

    folderButton.click();
    await vi.waitFor(() => {
      expect(findFolderItem('C:\\notes\\sub')).not.toBeNull();
    });

    findFolderItem('C:\\notes\\sub').click();
    await vi.waitFor(() => {
      expect(findFolderItem('C:\\notes\\sub\\child.md')).not.toBeNull();
    });

    const folderFilter = document.querySelector('#folder-filter');
    folderFilter.value = 'child';
    folderFilter.dispatchEvent(new Event('input', { bubbles: true }));
    expect(findFolderItem('C:\\notes\\root.md')).toBeNull();
    expect(findFolderItem('C:\\notes\\sub\\child.md')).not.toBeNull();
  });

  it('follows system theme when set to system and persists behavior settings separately', async () => {
    window.matchMedia = vi.fn((query) => ({
      matches: query === '(prefers-color-scheme: dark)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }));

    await import('../../src/renderer/app.js');
    await vi.waitFor(() => {
      expect(window.fucktypora.files.recent).toHaveBeenCalled();
    });

    expect(document.querySelector('#app-frame')?.dataset.theme).toBe('dark');

    document.querySelector('[data-action="open-palette"]').click();
    const prefCmd = await vi.waitFor(() => {
      const btn = document.querySelector('[data-command-id="preferences"]');
      if (!btn) throw new Error('Preferences not listed');
      return btn;
    });
    prefCmd.click();

    await vi.waitFor(() => {
      expect(document.querySelector('#preferences-dialog')?.open).toBe(true);
    });
    document.querySelector('#pref-auto-save').checked = true;
    document.querySelector('#pref-spellcheck').checked = true;
    document.querySelector('#preferences-dialog form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );

    expect(JSON.parse(localStorage.getItem('fucktypora-settings'))).toMatchObject({
      autoPair: true,
      autoSave: true,
      restoreSession: true,
      spellcheck: true
    });
    expect(window.fucktypora.system.setSpellCheck).toHaveBeenCalledWith(true);
  });

});
