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
      openExternal: vi.fn(),
      about: vi.fn()
    },
    events: {
      onMenuCommand: vi.fn(),
      onCloseRequest: vi.fn(),
      onOpenPath: vi.fn()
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
  });

  afterEach(() => {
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
    expect(editorContent?.getAttribute('contenteditable')).toBe('true');
    expect(editorContent?.textContent).toContain('已打开文件');

    document.querySelector('[data-mode="split"]').click();
    expect(editorPane.hidden).toBe(false);
    expect(previewPane.hidden).toBe(false);
    // The left pane stays plain source, the right pane is rendered HTML.
    expect(editorContent?.textContent).toContain('# 已打开文件');
    expect(preview.querySelector('h1')?.textContent).toBe('已打开文件');
    expect(preview.firstElementChild?.dataset.line).toBe('1');

    document.querySelector('[data-mode="source"]').click();
    expect(previewPane.hidden).toBe(true);
    expect(editorPane.hidden).toBe(false);

    document.querySelector('[data-mode="instant"]').click();
    expect(previewPane.hidden).toBe(true);
    expect(editorPane.hidden).toBe(false);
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
});
