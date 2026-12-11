import { undo } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearInlineFormatting,
  indentLines,
  insertCodeBlock,
  insertLineBelow,
  insertLink,
  insertTable,
  jumpToLine,
  selectCurrentLine,
  setHeadingLevel,
  toggleBlockquote,
  toggleList,
  toggleTaskAtCursor,
  wrapSelection
} from '../../src/renderer/commands.js';
import { createEditor } from '../../src/renderer/editor.js';
import { createInstantPreview } from '../../src/renderer/instant-preview.js';

const views = [];

function createView(doc = '') {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [markdown()] }),
    parent
  });
  views.push(view);
  return view;
}

afterEach(() => {
  while (views.length) views.pop().destroy();
  document.body.replaceChildren();
});

describe('formatting commands', () => {
  it('wraps selected text and keeps selection over the content', () => {
    const view = createView('hello');
    view.dispatch({ selection: { anchor: 0, head: 5 } });

    expect(wrapSelection(view, '**', '粗体')).toBe(true);

    expect(view.state.doc.toString()).toBe('**hello**');
    expect(view.state.selection.main.from).toBe(2);
    expect(view.state.selection.main.to).toBe(7);
  });

  it('unwraps text that is already wrapped', () => {
    const view = createView('**hello**');
    view.dispatch({ selection: { anchor: 2, head: 7 } });

    expect(wrapSelection(view, '**', '粗体')).toBe(true);

    expect(view.state.doc.toString()).toBe('hello');
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(5);
  });

  it('inserts a placeholder when the selection is empty', () => {
    const view = createView('');
    view.dispatch({ selection: { anchor: 0 } });

    expect(wrapSelection(view, '*', '斜体')).toBe(true);

    expect(view.state.doc.toString()).toBe('*斜体*');
    expect(view.state.selection.main.from).toBe(1);
    expect(view.state.selection.main.to).toBe(3);
  });
});

describe('link and task commands', () => {
  it('preserves selected label and selects the URL placeholder', () => {
    const view = createView('墨屿');
    view.dispatch({ selection: { anchor: 0, head: 2 } });

    expect(insertLink(view)).toBe(true);

    expect(view.state.doc.toString()).toBe('[墨屿](https://)');
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to))
      .toBe('https://');
  });

  it('selects the URL placeholder when no text is selected', () => {
    const view = createView('');
    view.dispatch({ selection: { anchor: 0 } });

    expect(insertLink(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('[文字](https://)');
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to))
      .toBe('https://');
  });

  it('toggles a task checkbox and converts a plain list item', () => {
    const view = createView('- [ ] 第一项\n- 第二项');

    view.dispatch({ selection: { anchor: 3 } });
    expect(toggleTaskAtCursor(view)).toBe(true);
    expect(view.state.doc.line(1).text).toBe('- [x] 第一项');

    view.dispatch({ selection: { anchor: view.state.doc.line(2).from + 2 } });
    expect(toggleTaskAtCursor(view)).toBe(true);
    expect(view.state.doc.line(2).text).toBe('- [ ] 第二项');
  });

  it('creates a task item from ordinary text', () => {
    const view = createView('普通段落');
    view.dispatch({ selection: { anchor: 0 } });

    expect(toggleTaskAtCursor(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('- [ ] 普通段落');
  });
});

describe('editor controls', () => {
  it('clamps and jumps to a valid source line', () => {
    const view = createView('# A\n\n正文\n## B');

    jumpToLine(view, 999);

    const line = view.state.doc.line(4);
    expect(view.state.selection.main.head).toBe(line.from);
    expect(view.hasFocus).toBe(true);
  });

  it('preserves text and history while changing view mode', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const editor = createEditor({
      parent,
      initialValue: '# 标题',
      onChange: () => {},
      onSelectionChange: () => {},
      onSave: () => {}
    });

    editor.view.dispatch({
      changes: { from: editor.view.state.doc.length, insert: '!' }
    });
    expect(editor.getValue()).toBe('# 标题!');

    editor.setMode('source');
    editor.setMode('split');
    editor.setMode('instant');

    expect(editor.isEditing()).toBe(false);
    editor.setEditing(true);
    expect(editor.isEditing()).toBe(true);
    expect(undo(editor.view)).toBe(true);
    expect(editor.getValue()).toBe('# 标题');
    expect(parent.querySelector('.fucktypora-mode-instant')).not.toBeNull();
    editor.destroy();
  });

  it('supports Typora heading, quote, list, code block, table, indent and clear-format commands', () => {
    const view = createView('普通段落');
    view.dispatch({ selection: { anchor: 0 } });

    expect(setHeadingLevel(view, 2)).toBe(true);
    expect(view.state.doc.toString()).toBe('## 普通段落');

    expect(setHeadingLevel(view, 2)).toBe(true);
    expect(view.state.doc.toString()).toBe('普通段落');

    expect(setHeadingLevel(view, 3)).toBe(true);
    expect(setHeadingLevel(view, 0)).toBe(true);
    expect(view.state.doc.toString()).toBe('普通段落');

    expect(toggleBlockquote(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('> 普通段落');
    expect(toggleBlockquote(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('普通段落');

    expect(toggleList(view, false)).toBe(true);
    expect(view.state.doc.toString()).toBe('- 普通段落');
    expect(indentLines(view, false)).toBe(true);
    expect(view.state.doc.toString()).toBe('  - 普通段落');
    expect(indentLines(view, true)).toBe(true);
    expect(view.state.doc.toString()).toBe('- 普通段落');
    expect(toggleList(view, true)).toBe(true);
    expect(view.state.doc.toString()).toBe('1. 普通段落');
    expect(toggleList(view, true)).toBe(true);
    expect(view.state.doc.toString()).toBe('普通段落');

    view.dispatch({ selection: { anchor: 0, head: 4 } });
    expect(wrapSelection(view, '**', '粗体')).toBe(true);
    expect(view.state.doc.toString()).toBe('**普通段落**');
    expect(clearInlineFormatting(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('普通段落');

    expect(selectCurrentLine(view)).toBe(true);
    expect(view.state.selection.main.from).toBe(0);
    expect(view.state.selection.main.to).toBe(4);

    expect(insertLineBelow(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('普通段落\n');

    expect(insertCodeBlock(view)).toBe(true);
    expect(view.state.doc.toString()).toContain('```\n\n```');

    const tableView = createView('前缀');
    tableView.dispatch({ selection: { anchor: 2 } });
    expect(insertTable(tableView)).toBe(true);
    expect(tableView.state.doc.toString()).toContain('| 列 1 | 列 2 | 列 3 |');
  });

  it('auto-wraps selected text when typing Typora delimiter pairs', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const editor = createEditor({
      parent,
      initialValue: 'hello world'
    });
    editor.setEditing(true);
    editor.view.dispatch({ selection: { anchor: 6, head: 11 } });

    const inputHandlers = editor.view.state.facet(EditorView.inputHandler);
    const wrapped = inputHandlers.some((fn) => fn(editor.view, 6, 11, '`'));
    expect(wrapped).toBe(true);
    expect(editor.getValue()).toBe('hello `world`');
    expect(editor.view.state.selection.main.from).toBe(7);
    expect(editor.view.state.selection.main.to).toBe(12);
    editor.destroy();
  });
});

describe('instant Markdown preview', () => {
  it('adds visual classes without changing the Markdown source', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const source = '# 一级标题\n\n普通 **重点** 和 `代码`\n\n> 引用';
    const view = new EditorView({
      state: EditorState.create({
        doc: source,
        extensions: [
          markdown(),
          createInstantPreview({ getMode: () => 'instant' })
        ]
      }),
      parent
    });
    views.push(view);

    expect(view.state.doc.toString()).toBe(source);
    expect(parent.querySelector('.cm-md-heading-1')).not.toBeNull();
    expect(parent.querySelector('.cm-md-strong')).not.toBeNull();
    expect(parent.querySelector('.cm-md-inline-code')).not.toBeNull();
  });

  it('renders formatted content away from the cursor and reveals source markers on the active line', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const source = [
      '# 一级标题',
      '',
      '普通 **重点**、*斜体*、`代码`、[链接](https://example.com)',
      '',
      '- 列表项',
      '',
      '```js',
      'const value = 1;',
      '```',
      '',
      '末尾'
    ].join('\n');
    const view = new EditorView({
      state: EditorState.create({
        doc: source,
        selection: { anchor: source.length },
        extensions: [
          markdown(),
          createInstantPreview({ getMode: () => 'instant' })
        ]
      }),
      parent
    });
    views.push(view);

    const content = parent.querySelector('.cm-content');
    expect(view.state.doc.toString()).toBe(source);
    expect(content.textContent).toContain('一级标题');
    expect(content.textContent).toContain('重点');
    expect(content.textContent).toContain('链接');
    expect(content.textContent).toContain('const value = 1;');
    expect(content.textContent).not.toContain('**重点**');
    expect(content.textContent).not.toContain('`代码`');
    expect(content.textContent).not.toContain('[链接](https://example.com)');
    expect(content.textContent).not.toContain('```js');
    expect(parent.querySelector('.cm-md-list-item')?.dataset.listMarker).toBe('•');

    view.dispatch({ selection: { anchor: source.indexOf('普通') } });

    expect(content.textContent).toContain('**重点**');
    expect(content.textContent).toContain('`代码`');
    expect(content.textContent).toContain('[链接](https://example.com)');
  });

  it('renders tables row by row and reveals only the edited row', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const source = [
      '| Name | Value |',
      '| --- | --- |',
      '| Alpha | 1 |',
      '| Beta | 2 |',
      '',
      'After the table.'
    ].join('\n');
    const view = new EditorView({
      state: EditorState.create({
        doc: source,
        selection: { anchor: source.length },
        extensions: [
          markdown(),
          createInstantPreview({ getMode: () => 'instant' })
        ]
      }),
      parent
    });
    views.push(view);

    const content = parent.querySelector('.cm-content');
    expect(parent.querySelectorAll('.cm-md-table-cell')).toHaveLength(6);
    expect(parent.querySelector('.cm-md-table-header-cell')).not.toBeNull();
    expect(parent.querySelector('.cm-md-table-separator')).not.toBeNull();
    expect(content.textContent).toContain('Name');
    expect(content.textContent).toContain('Alpha');
    expect(content.textContent).not.toContain('| Name | Value |');
    expect(content.textContent).not.toContain('---');
    expect(view.state.doc.toString()).toBe(source);

    view.dispatch({ selection: { anchor: source.indexOf('Alpha') } });

    expect(content.textContent).toContain('| Alpha | 1 |');
    expect(content.textContent).toContain('Name');
    expect(parent.querySelectorAll('.cm-md-table-cell')).toHaveLength(4);
    expect(parent.querySelector('.cm-md-table-source-row')).not.toBeNull();
    expect(view.state.doc.toString()).toBe(source);

    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        bubbles: true,
        cancelable: true
      })
    );

    expect(parent.querySelectorAll('.cm-md-table-cell')).toHaveLength(6);
    expect(parent.querySelector('.cm-md-table-source-row')).toBeNull();
    expect(view.state.selection.main.head).toBeGreaterThan(source.indexOf('Beta'));
  });
});
