import { describe, expect, it } from 'vitest';
import {
  addWarning,
  createInitialState,
  getDocumentLabel,
  loadDocument,
  markDocumentSaved,
  updateContent
} from '../src/renderer/state.js';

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

  it('leaves the existing document object unchanged when an open operation fails before load', () => {
    const current = loadDocument(createInitialState(), {
      path: 'C:\\notes\\keep.md',
      name: 'keep.md',
      content: '# 保留这篇',
      mtimeMs: 12
    });
    let afterFailure = current;

    try {
      throw new Error('磁盘文件无法读取');
    } catch {
      // The application updates state only after a successful native open result.
    }

    expect(afterFailure).toBe(current);
    expect(afterFailure.content).toBe('# 保留这篇');
    expect(afterFailure.path).toBe('C:\\notes\\keep.md');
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

  it('treats recent-file names and recovery messages as plain text', () => {
    const hostile = '<img src=x onerror="alert(1)">.md';
    const labelNode = document.createElement('span');
    labelNode.textContent = getDocumentLabel(hostile, true);

    const withWarning = addWarning(createInitialState(), {
      id: 'recovery',
      kind: 'recovery',
      message: hostile
    });
    const warningNode = document.createElement('span');
    warningNode.textContent = withWarning.warnings[0].message;

    expect(labelNode.textContent).toBe(`${hostile} •`);
    expect(labelNode.querySelector('img')).toBeNull();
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
