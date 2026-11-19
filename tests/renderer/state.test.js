import { describe, expect, it } from 'vitest';
import {
  addWarning,
  countCharacters,
  countWords,
  createInitialState,
  getDocumentLabel,
  loadDocument,
  markDocumentSaved,
  removeWarning,
  updateContent
} from '../../src/renderer/state.js';

describe('document state', () => {
  it('tracks exact content inequality and restores the saved state', () => {
    const initial = loadDocument(createInitialState(), {
      path: 'C:\\notes\\a.md',
      name: 'a.md',
      content: '# A',
      bom: true,
      mtimeMs: 10
    });

    const changed = updateContent(initial, '# A\n\n正文');
    expect(changed.dirty).toBe(true);

    const restored = updateContent(changed, '# A');
    expect(restored.dirty).toBe(false);
  });

  it('updates document identity only after a save result', () => {
    const state = updateContent(createInitialState(), '草稿');
    const saved = markDocumentSaved(state, {
      path: 'C:\\notes\\draft.md',
      name: 'draft.md',
      content: '草稿',
      bom: false,
      mtimeMs: 42
    });

    expect(saved).toMatchObject({
      path: 'C:\\notes\\draft.md',
      title: 'draft.md',
      dirty: false,
      mtimeMs: 42
    });
  });

  it('keeps edits made while a save is in flight dirty', () => {
    const editing = updateContent(createInitialState(), '保存快照');
    const editedDuringSave = updateContent(editing, '保存快照\\n\\n等待期间新增');
    const saved = markDocumentSaved(editedDuringSave, {
      path: 'C:\\notes\\draft.md',
      name: 'draft.md',
      content: '保存快照',
      bom: false,
      mtimeMs: 43
    });

    expect(saved.content).toBe('保存快照\\n\\n等待期间新增');
    expect(saved.savedContent).toBe('保存快照');
    expect(saved.dirty).toBe(true);
    expect(saved.path).toBe('C:\\notes\\draft.md');
  });

  it('keeps warnings unique by id', () => {
    const first = addWarning(createInitialState(), {
      id: 'external',
      kind: 'external',
      message: '旧消息'
    });
    const second = addWarning(first, {
      id: 'external',
      kind: 'external',
      message: '新消息'
    });

    expect(second.warnings).toEqual([
      {
        id: 'external',
        kind: 'external',
        message: '新消息'
      }
    ]);
    expect(removeWarning(second, 'external').warnings).toEqual([]);
  });

  it('counts Unicode characters and mixed Chinese/Latin words', () => {
    expect(countCharacters('墨屿😀')).toBe(3);
    expect(countWords('你好 Inkstone editor')).toBe(4);
  });

  it('uses a plain-text title and a marker for unsaved content', () => {
    expect(getDocumentLabel('<草稿>.md', true)).toBe('<草稿>.md •');
  });
});
