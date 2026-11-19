import { describe, expect, it } from 'vitest';
import {
  addWarning,
  createInitialState,
  loadDocument,
  markDocumentSaved,
  updateContent
} from '../src/renderer/state.js';
import { attemptDocumentOpen } from '../src/renderer/document-open.js';
import {
  createPlainTextElement,
  renderRecentList
} from '../src/renderer/ui-render.js';

describe('application state acceptance', () => {
  it('sets dirty when content differs and clears it when the saved text returns', () => {
    const saved = loadDocument(createInitialState(), {
      path: 'C:\\notes\\acceptance.md',
      name: 'acceptance.md',
      content: '# 验收',
      mtimeMs: 10
    });

    const changed = updateContent(saved, '# 验收\n\n新增内容');
    expect(changed.dirty).toBe(true);
    expect(updateContent(changed, '# 验收').dirty).toBe(false);
  });

  it('preserves document and recovery state when the real open transaction fails', async () => {
    const current = loadDocument(createInitialState(), {
      path: 'C:\\notes\\keep.md',
      name: 'keep.md',
      content: '# 保留这篇',
      mtimeMs: 12
    });
    const recoveryId = 'draft-keep';
    let reportedError = null;

    const result = await attemptDocumentOpen({
      currentState: current,
      recoveryId,
      openDocument: async () => {
        throw new Error('磁盘文件无法读取');
      },
      onLoaded: () => {
        throw new Error('failed open must not load');
      },
      onError: (error) => {
        reportedError = error;
      }
    });

    expect(result).toMatchObject({
      opened: false,
      cancelled: false,
      state: current,
      recoveryId
    });
    expect(result.state.content).toBe('# 保留这篇');
    expect(result.state.path).toBe('C:\\notes\\keep.md');
    expect(reportedError?.message).toBe('磁盘文件无法读取');
  });

  it('updates path and saved content only after a successful save result', () => {
    const edited = updateContent(createInitialState(), '# 草稿');
    const saved = markDocumentSaved(edited, {
      path: 'C:\\notes\\saved.md',
      name: 'saved.md',
      content: '# 草稿',
      bom: false,
      mtimeMs: 20
    });

    expect(saved).toMatchObject({
      path: 'C:\\notes\\saved.md',
      title: 'saved.md',
      content: '# 草稿',
      savedContent: '# 草稿',
      dirty: false,
      mtimeMs: 20
    });
  });

  it('renders hostile recent-file names and recovery messages through the real plain-text paths', () => {
    const hostile = '<img src=x onerror="alert(1)">.md';
    const container = document.createElement('div');
    renderRecentList(container, [{ name: hostile, path: `C:\\notes\\${hostile}` }]);

    const withWarning = addWarning(createInitialState(), {
      id: 'recovery',
      kind: 'recovery',
      message: hostile
    });
    const warningNode = createPlainTextElement(
      'span',
      withWarning.warnings[0].message
    );

    expect(container.textContent).toContain(hostile);
    expect(container.querySelector('img')).toBeNull();
    expect(warningNode.textContent).toBe(hostile);
    expect(warningNode.querySelector('img')).toBeNull();
  });

  it('keeps UTF-8 and BOM metadata from a successful open result', () => {
    const loaded = loadDocument(createInitialState(), {
      path: 'C:\\notes\\unicode.md',
      name: 'unicode.md',
      content: '你好，墨屿',
      encoding: 'utf8',
      bom: true,
      mtimeMs: 30
    });

    expect(loaded.content).toBe('你好，墨屿');
    expect(loaded.encoding).toBe('utf8');
    expect(loaded.bom).toBe(true);
  });
});
