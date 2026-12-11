import { afterEach, describe, expect, it, vi } from 'vitest';
import { history, undo } from '@codemirror/commands';
import { EditorState, Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import MarkdownIt from 'markdown-it';
import {
  createInstantPreview,
  instantBlockScan,
  instantTableBlocks,
  tableBlocksField
} from '../../src/renderer/instant-preview.js';

// The split preview builds its instance with these same options, so the table
// rule behaves identically here; instant mode has to agree with it.
const markdown = new MarkdownIt({ html: false, linkify: true });

const views = [];

function createState(doc, mode = 'instant') {
  return EditorState.create({
    doc,
    extensions: createInstantPreview({ getMode: () => mode })
  });
}

function tableRange(block) {
  return `${block.fromLine}-${block.toLine}`;
}

function instantTableLines(doc, mode = 'instant') {
  return instantTableBlocks(createState(doc, mode)).map(
    tableRange
  );
}

// markdown-it reports line ranges as 0-based, end-exclusive indices.
function markdownTableLines(doc) {
  return markdown
    .parse(doc, {})
    .filter((token) => token.type === 'table_open')
    .map((token) => `${token.map[0] + 1}-${token.map[1]}`);
}

function countLineReads(run) {
  const original = Text.prototype.line;
  let calls = 0;
  const spy = vi.spyOn(Text.prototype, 'line').mockImplementation(
    function read(...args) {
      calls += 1;
      return original.apply(this, args);
    }
  );
  try {
    run();
  } finally {
    spy.mockRestore();
  }
  return calls;
}

function documentWith(tables, fillerLines) {
  const parts = [];
  for (let index = 0; index < tables; index += 1) {
    parts.push(
      `| h${index} | k${index} |`,
      `| --- | --- |`,
      `| v${index} | w${index} |`
    );
    for (let filler = 0; filler < fillerLines; filler += 1) {
      parts.push('', `prose ${index}-${filler}`);
    }
  }
  return parts.join('\n');
}

function createView(doc, mode = 'instant') {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: createStateWith(doc, mode)
  });
  views.push(view);
  return view;
}

function createStateWith(doc, mode) {
  return EditorState.create({
    doc,
    extensions: [history(), createInstantPreview({ getMode: () => mode })]
  });
}

afterEach(() => {
  views.splice(0).forEach((view) => view.destroy());
});

describe('instant table syntax matches the Markdown renderer', () => {
  const delimiterRows = [
    '| - | - |',
    '| --- | --- |',
    '|:--:|:-:|',
    '|:---|---|',
    '|---:|---:|',
    '|-|-|',
    '| -- | -- |',
    '| - | - | '
  ];

  it.each(delimiterRows)('accepts delimiter row: %s', (delimiter) => {
    const doc = ['| a | b |', delimiter, '| 1 | 2 |'].join('\n');

    expect(markdownTableLines(doc)).toEqual(['1-3']);
    expect(instantTableLines(doc)).toEqual(markdownTableLines(doc));
  });

  const proseDocs = [
    ['cell without dashes', '| a | b |\n| x | y |\n| 1 | 2 |'],
    ['colon without dashes', '| a | b |\n| : | : |\n| 1 | 2 |'],
    ['one bad cell', '| a | b |\n| - | x |\n| 1 | 2 |'],
    ['empty middle cell', '| a | b |\n| --- || --- |\n| 1 | 2 |'],
    ['setext heading', 'a | b\n---\nc'],
    ['fenced code', '```\n| a | b |\n| - | - |\n| 1 | 2 |\n```'],
    ['column count mismatch', '| a |\n| - | - |\n| 1 | 2 |'],
    ['header only', '| a | b |']
  ];

  it.each(proseDocs)('leaves %s out of table editing', (_label, doc) => {
    expect(markdownTableLines(doc)).toEqual([]);
    expect(instantTableLines(doc)).toEqual([]);
  });

  it('agrees on table ranges for whole documents', () => {
    const docs = [
      ['| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |', 'body rows'],
      ['Intro\n\n| a | b |\n|:--:|--:|\n| 1 | 2 |\n\nOutro', 'surrounded'],
      [' | a | b |\n | - | - |\n | 1 | 2 |', 'one space indent'],
      ['| a | b |\n| - | - |\n| 1 | 2 |\n\n| c | d |\n| - | - |\n| 3 | 4 |', 'two tables'],
      ['| a | b |\n| - | - |\n| 1 | 2 |', 'ends at last line'],
      ['| - | - |\n| - | - |\n| a | b |', 'dash-only header row'],
      ['| a |\\|b |\n| - | - |\n| 1 | 2 |', 'escaped pipe header']
    ];

    for (const [doc, label] of docs) {
      expect(markdownTableLines(doc), label).not.toHaveLength(0);
      expect(instantTableLines(doc), label).toEqual(markdownTableLines(doc));
    }
  });

  it('renders the rows the Markdown renderer accepts as a table', () => {
    const view = createView('| a | b |\n| - | - |\n| 1 | 2 |\n\nAfter the table.');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    expect(view.dom.querySelectorAll('.cm-md-table-cell')).toHaveLength(4);
    expect(view.dom.querySelector('.cm-md-table-header-cell')).not.toBeNull();
    expect(view.dom.querySelector('.cm-md-table-separator')).not.toBeNull();
    expect(view.dom.textContent).not.toContain('| - | - |');
    expect(view.dom.textContent).toContain('1');
  });
});

describe('cached table blocks', () => {
  function applyTransaction(state, ...specs) {
    return state.update(...specs).state;
  }

  it('scans once per document version and memoizes the result', () => {
    const doc = documentWith(2, 30);
    let state;

    // Creating the state pays for exactly one walk of the document: the block
    // decoration field reads the cache, and later readers get the memo.
    const createCalls = countLineReads(() => {
      state = createState(doc);
    });
    const lines = state.doc.lines;

    expect(instantTableBlocks(state)).toHaveLength(2);
    expect(createCalls).toBeGreaterThanOrEqual(lines);
    expect(createCalls).toBeLessThan(lines * 2.5);
    expect(countLineReads(() => instantTableBlocks(state))).toBe(0);
  });

  it('shares one scan between both decoration passes', () => {
    const doc = documentWith(2, 40);
    const view = createView(doc);

    expect(instantTableBlocks(view.state)).toHaveLength(2);
    expect(countLineReads(() => instantTableBlocks(view.state))).toBe(0);
    expect(view.state.field(tableBlocksField).blocks()).toBe(
      instantTableBlocks(view.state)
    );
  });

  it('keeps cursor moves off the document scan', () => {
    const doc = documentWith(2, 40);
    const state = createState(doc);
    const lines = state.doc.lines;
    let moved;

    const moveCalls = countLineReads(() => {
      moved = applyTransaction(state, { selection: { anchor: lines * 3 } });
    });

    // Two tables, so the rebuild may touch a couple of rows, but nothing that
    // scales with the document: one scan alone costs about 2 * lines.
    expect(moveCalls).toBeLessThan(lines / 4);
    expect(moved.field(tableBlocksField)).toBe(state.field(tableBlocksField));
    expect(instantTableBlocks(moved)).toBe(instantTableBlocks(state));
  });

  it('does not grow cursor cost with document size', () => {
    const moveCost = (filler) => {
      const state = createState(documentWith(2, filler));
      const lines = state.doc.lines;
      const calls = countLineReads(() =>
        applyTransaction(state, { selection: { anchor: 12 } })
      );
      return { lines, calls };
    };
    const small = moveCost(20);
    const large = moveCost(90);

    expect(large.lines).toBeGreaterThan(small.lines * 3);
    expect(large.calls).toBeLessThanOrEqual(small.calls + 2);
  });

  it('does not scan while instant preview is disabled', () => {
    const doc = documentWith(3, 20);
    let state;

    const createCalls = countLineReads(() => {
      state = createState(doc, 'source');
    });
    const moveCalls = countLineReads(() =>
      applyTransaction(state, { selection: { anchor: state.doc.length } })
    );
    const typeCalls = countLineReads(() =>
      applyTransaction(state, { changes: { from: 0, insert: '#' } })
    );

    expect(createCalls).toBe(0);
    expect(moveCalls).toBe(0);
    expect(typeCalls).toBe(0);
  });

  it('refreshes for several transactions in one dispatch', () => {
    const view = createView(documentWith(2, 10));
    const insertedText = '| x | y |\n| - | - |\n| 1 | 2 |\n\n';
    const before = instantTableBlocks(view.state).map(tableRange);

    expect(before).toHaveLength(2);

    const insert = view.state.update({ changes: { from: 0, insert: insertedText } });
    const move = insert.state.update({ selection: { anchor: 4 } });
    view.dispatch([insert, move]);
    const blocks = instantTableBlocks(view.state);

    expect(view.state.doc.line(1).text).toBe('| x | y |');
    // A merged spec would map this anchor through the insertion, so 4 here
    // means the two transactions ran one after the other.
    expect(view.state.selection.main.anchor).toBe(4);
    expect(blocks).toHaveLength(3);
    expect(view.state.doc.line(blocks[0].fromLine).text).toBe('| x | y |');

    view.dispatch({ changes: { from: 0, to: insertedText.length } });

    expect(instantTableBlocks(view.state).map(tableRange)).toEqual(before);
  });

  it('recomputes after a document edit that changes table shape', () => {
    const state = createState(documentWith(2, 10));
    const before = instantTableBlocks(state).map(tableRange);

    const delimiterToText = state.update({
      changes: {
        from: state.doc.line(2).from,
        to: state.doc.line(2).to,
        insert: '| x | y |'
      }
    }).state;

    expect(instantTableBlocks(delimiterToText).map(tableRange)).not.toEqual(before);
    expect(instantTableBlocks(delimiterToText)).toHaveLength(1);
  });

  it('restores the separator widget after undo', () => {
    const view = createView('| a | b |\n| --- | --- |\n| 1 | 2 |');
    const separator = () => view.dom.querySelectorAll('.cm-md-table-separator').length;

    expect(separator()).toBe(1);

    view.dispatch({ changes: { from: 0, insert: '# x\n\n' } });
    expect(separator()).toBe(1);
    expect(view.state.doc.line(3).text).toBe('| a | b |');

    expect(undo(view)).toBe(true);
    expect(view.state.doc.toString()).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |');
    expect(separator()).toBe(1);
    expect(view.dom.textContent).toContain('1');
  });

  it('reads the cache when Escape leaves table editing', () => {
    const doc = documentWith(1, 200);
    const view = createView(doc);
    const table = instantTableBlocks(view.state)[0];

    view.dispatch({ selection: { anchor: table.from + 2 } });
    const cache = view.state.field(tableBlocksField);

    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        bubbles: true,
        cancelable: true
      })
    );

    expect(view.state.selection.main.head).toBeGreaterThan(table.from);
    expect(view.state.field(tableBlocksField)).toBe(cache);
  });
});


describe('instant preview block polish', () => {
  it('keeps the visual indentation of nested list items', () => {
    const view = createView('- parent\n  - child\n    - grandchild\n\nEnd');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const items = [...view.dom.querySelectorAll('.cm-line.cm-md-list-item')];
    expect(items.map((item) => item.textContent.trim())).toEqual([
      'parent',
      'child',
      'grandchild'
    ]);
    expect(items[1].getAttribute('style')).toContain('--list-indent: 2');
    expect(items[2].getAttribute('style')).toContain('--list-indent: 4');
  });

  it('renders a standalone thematic break instead of three hyphens', () => {
    const view = createView('# Top\n\n---\n\nAfter');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    expect(view.dom.querySelectorAll('.cm-line.cm-md-hr')).toHaveLength(1);
    expect(view.dom.textContent).not.toContain('---');
  });

  it('leaves a setext heading underline as source text', () => {
    const view = createView('Title\n---\n\nAfter');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    expect(view.dom.querySelectorAll('.cm-line.cm-md-hr')).toHaveLength(0);
  });

  it('toggles task list checkboxes from the editor', () => {
    const view = createView('- [ ] first\n- [x] second\n\nEnd');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const boxes = [...view.dom.querySelectorAll('.cm-md-task-checkbox')];
    expect(boxes).toHaveLength(2);
    expect(boxes[0].checked).toBe(false);
    expect(boxes[1].checked).toBe(true);

    boxes[0].dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );

    expect(view.state.doc.line(1).text).toBe('- [x] first');
  });

  it('keeps task checkbox indentation for nested tasks', () => {
    const view = createView('- [ ] parent\n  - [ ] child\n\nEnd');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const items = [...view.dom.querySelectorAll('.cm-line.cm-md-list-item')];
    expect(items[1].getAttribute('style')).toContain('--list-indent: 2');
    expect(items[1].querySelector('.cm-md-task-checkbox')).not.toBeNull();
  });
  it('caches fence metadata with the same scan as tables', () => {
    const state = createState('```js\ncode\n```\n\ntext');
    const scan = instantBlockScan(state);

    expect([...scan.fenceLines]).toEqual([1, 3]);
    expect([...scan.codeLines]).toEqual([2]);
    expect(countLineReads(() => instantBlockScan(state))).toBe(0);
  });

  it('renders an image-only line as a block image and reveals source at the cursor', async () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: '![封面](assets/a.png)\n\nEnd',
        extensions: [
          history(),
          createInstantPreview({
            getMode: () => 'instant',
            resolveImageSource: async (source) =>
              `file:///C:/notes/${source}`
          })
        ]
      })
    });
    views.push(view);

    view.dispatch({ selection: { anchor: view.state.doc.length } });

    let image = null;
    for (let attempt = 0; attempt < 20 && !image; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      image = view.dom.querySelector('.cm-md-image img');
    }
    expect(image).not.toBeNull();
    expect(image.getAttribute('src')).toBe('file:///C:/notes/assets/a.png');
    expect(view.dom.querySelector('figcaption')?.textContent).toBe('封面');

    view.dispatch({ selection: { anchor: 1 } });
    expect(view.dom.textContent).toContain('![封面](assets/a.png)');
  });

  it('keeps source markers hidden while read-only even with a selection', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: '# 标题\n\n正文',
        extensions: [
          EditorState.readOnly.of(true),
          createInstantPreview({ getMode: () => 'instant' })
        ]
      })
    });
    views.push(view);

    view.dispatch({ selection: { anchor: 2 } });

    expect(view.dom.querySelector('.cm-md-heading-1')).not.toBeNull();
    expect(view.dom.textContent).not.toContain('#');
  });

  it('still lets preview task checkboxes change the document while read-only', () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: '- [ ] task\n\nEnd',
        extensions: [
          EditorState.readOnly.of(true),
          createInstantPreview({ getMode: () => 'instant' })
        ]
      })
    });
    views.push(view);
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const checkbox = view.dom.querySelector('.cm-md-task-checkbox');
    expect(checkbox).not.toBeNull();
    checkbox.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );

    expect(view.state.doc.line(1).text).toBe('- [x] task');
  });

  it('scans mermaid blocks and renders SVG widgets that switch to source on click and back on Escape', async () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const renderMermaid = vi.fn(async (source) => ({
      ok: true,
      svg: `<svg data-test="mermaid">${source}</svg>`
    }));
    const doc = [
      '# 文档标题',
      '',
      '```mermaid',
      'flowchart TD',
      '    A["开始"] --> B["结束"]',
      '```',
      '',
      '尾段'
    ].join('\n');

    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        extensions: [
          history(),
          createInstantPreview({
            getMode: () => 'instant',
            getTheme: () => 'light',
            renderMermaid
          })
        ]
      })
    });
    views.push(view);

    // Move cursor to the bottom line so the mermaid block renders as a diagram.
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const scan = instantBlockScan(view.state);
    expect(scan.mermaidBlocks).toHaveLength(1);
    expect(scan.mermaidBlocks[0].source).toBe(
      'flowchart TD\n    A["开始"] --> B["结束"]'
    );

    let widget = null;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      widget = view.dom.querySelector('.cm-md-mermaid.is-rendered');
      if (widget) break;
    }
    expect(widget).not.toBeNull();
    expect(widget.querySelector('svg[data-test="mermaid"]')).not.toBeNull();

    // Clicking the diagram moves the cursor inside the block and reveals source.
    widget.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    );
    expect(view.dom.querySelector('.cm-md-mermaid')).toBeNull();
    expect(view.dom.textContent).toContain('flowchart TD');

    // Pressing Escape inside the mermaid block exits to the next line and re-renders.
    const esc = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    });
    view.contentDOM.dispatchEvent(esc);
    expect(view.dom.querySelector('.cm-md-mermaid')).not.toBeNull();
  });

});
