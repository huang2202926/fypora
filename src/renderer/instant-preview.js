import { StateField } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap
} from '@codemirror/view';

export const INSTANT_PREVIEW_MAX_LINES = 5000;
export const INSTANT_PREVIEW_MAX_CHARS = 250_000;

export function shouldEnableInstantPreview({
  lineCount = 0,
  length = 0,
  mode = 'instant'
} = {}) {
  return (
    mode === 'instant' &&
    lineCount <= INSTANT_PREVIEW_MAX_LINES &&
    length <= INSTANT_PREVIEW_MAX_CHARS
  );
}

const headingDecoration = Array.from({ length: 6 }, (_, index) =>
  Decoration.line({ class: `cm-md-heading-${index + 1}` })
);
const blockquoteDecoration = Decoration.line({ class: 'cm-md-blockquote' });
const codeLineDecoration = Decoration.line({ class: 'cm-md-code-line' });
const hiddenDecoration = Decoration.replace({});
const markDecoration = Decoration.mark({ class: 'cm-md-mark' });
const strongDecoration = Decoration.mark({ class: 'cm-md-strong' });
const emphasisDecoration = Decoration.mark({ class: 'cm-md-emphasis' });
const strikethroughDecoration = Decoration.mark({ class: 'cm-md-strike' });
const inlineCodeDecoration = Decoration.mark({ class: 'cm-md-inline-code' });
const linkDecoration = Decoration.mark({ class: 'cm-md-link' });
const tableCellDecoration = Decoration.mark({ class: 'cm-md-table-cell' });
const tableHeaderCellDecoration = Decoration.mark({
  class: 'cm-md-table-cell cm-md-table-header-cell'
});
const tableSourceRowDecoration = Decoration.line({
  class: 'cm-md-table-source-row'
});

function addMark(decorations, from, to, decoration) {
  if (to > from) {
    decorations.push(decoration.range(from, to));
  }
}

function addSyntax(decorations, from, to, selected) {
  if (to <= from) return;
  decorations.push(
    (selected ? markDecoration : hiddenDecoration).range(from, to)
  );
}

function overlapsRanges(from, to, ranges) {
  return ranges.some((range) => range.from < to && range.to > from);
}

function splitTableRow(text) {
  let value = String(text ?? '').trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|')) value = value.slice(0, -1);
  return value.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

function isTableDelimiter(text) {
  const cells = splitTableRow(text);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-+:?$/.test(cell))
  );
}

function findTableBlocks(doc) {
  const blocks = [];
  let fence = null;
  let lineNumber = 1;

  while (lineNumber <= doc.lines) {
    const line = doc.line(lineNumber);
    const fenceMatch = line.text.match(/^ {0,3}(`{3,}|~{3,})/);

    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (fence === null) {
        fence = { character: marker[0], length: marker.length };
      } else if (
        marker[0] === fence.character &&
        marker.length >= fence.length
      ) {
        fence = null;
      }
      lineNumber += 1;
      continue;
    }

    if (fence !== null) {
      lineNumber += 1;
      continue;
    }

    if (lineNumber < doc.lines) {
      const delimiterLine = doc.line(lineNumber + 1);
      const headerCells = splitTableRow(line.text);
      const delimiterCells = splitTableRow(delimiterLine.text);
      const hasTableShape =
        line.text.includes('|') &&
        isTableDelimiter(delimiterLine.text) &&
        headerCells.length === delimiterCells.length;

      if (hasTableShape) {
        let endLineNumber = lineNumber + 1;
        while (endLineNumber < doc.lines) {
          const nextLine = doc.line(endLineNumber + 1);
          if (!nextLine.text.trim() || !nextLine.text.includes('|')) break;
          endLineNumber += 1;
        }

        blocks.push({
          from: line.from,
          to: doc.line(endLineNumber).to,
          fromLine: lineNumber,
          toLine: endLineNumber
        });
        lineNumber = endLineNumber + 1;
        continue;
      }
    }

    lineNumber += 1;
  }

  return blocks;
}

function tableLineMap(blocks) {
  const lines = new Map();
  for (const table of blocks) {
    for (let number = table.fromLine; number <= table.toLine; number += 1) {
      lines.set(number, {
        ...table,
        role:
          number === table.fromLine
            ? 'header'
            : number === table.fromLine + 1
              ? 'delimiter'
              : 'body',
        bodyIndex: Math.max(0, number - (table.fromLine + 2))
      });
    }
  }
  return lines;
}

// findTableBlocks walks the whole document, so its result is cached per
// document version and only scanned when a consumer actually asks for it.
class TableBlocksCache {
  constructor(doc) {
    this.doc = doc;
    this.value = null;
  }

  blocks() {
    // An empty scan is still a scan, so a found-nothing result is cached too.
    if (!this.value) {
      this.value = findTableBlocks(this.doc);
    }
    return this.value;
  }
}

export const tableBlocksField = StateField.define({
  create(state) {
    return new TableBlocksCache(state.doc);
  },
  update(cache, transaction) {
    return transaction.docChanged
      ? new TableBlocksCache(transaction.state.doc)
      : cache;
  }
});

export function instantTableBlocks(state) {
  const cache = state.field(tableBlocksField, false);
  return cache ? cache.blocks() : findTableBlocks(state.doc);
}

function tableRowLayout(text) {
  const pipes = [];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\\') {
      index += 1;
      continue;
    }
    if (text[index] === '|') pipes.push(index);
  }
  if (!pipes.length) return null;

  const firstPipe = pipes[0];
  const lastPipe = pipes[pipes.length - 1];
  const hasLeadingPipe = text.slice(0, firstPipe).trim() === '';
  const hasTrailingPipe = text.slice(lastPipe + 1).trim() === '';
  const contentStart = hasLeadingPipe ? firstPipe + 1 : 0;
  const contentEnd = hasTrailingPipe ? lastPipe : text.length;
  const syntaxRanges = [];
  const cells = [];
  let cellStart = contentStart;

  if (hasLeadingPipe) {
    syntaxRanges.push({ from: 0, to: firstPipe + 1 });
  }

  for (const pipe of pipes) {
    if (pipe < contentStart || pipe >= contentEnd) continue;
    cells.push({ from: cellStart, to: pipe });
    syntaxRanges.push({ from: pipe, to: pipe + 1 });
    cellStart = pipe + 1;
  }
  cells.push({ from: cellStart, to: contentEnd });

  if (hasTrailingPipe) {
    syntaxRanges.push({ from: lastPipe, to: text.length });
  }

  return { cells, syntaxRanges };
}

function addTableRowDecorations(decorations, line, tableLine) {
  const classes = ['cm-md-table-line'];
  if (tableLine.role === 'header') {
    classes.push('cm-md-table-header-row');
  } else {
    classes.push('cm-md-table-body-row');
    if (tableLine.bodyIndex % 2 === 0) {
      classes.push('cm-md-table-striped-row');
    }
    if (line.number === tableLine.toLine) {
      classes.push('cm-md-table-last-row');
    }
  }
  decorations.push(Decoration.line({ class: classes.join(' ') }).range(line.from));

  const layout = tableRowLayout(line.text);
  if (!layout) return;

  for (const range of layout.syntaxRanges) {
    addSyntax(decorations, line.from + range.from, line.from + range.to, false);
  }

  const cellDecoration =
    tableLine.role === 'header'
      ? tableHeaderCellDecoration
      : tableCellDecoration;
  for (const cell of layout.cells) {
    addMark(
      decorations,
      line.from + cell.from,
      line.from + cell.to,
      cellDecoration
    );
  }

  addInlineDecorations(decorations, line, false);
}

class TableSeparatorWidget extends WidgetType {
  constructor(from) {
    super();
    this.from = from;
  }

  eq(other) {
    return other instanceof TableSeparatorWidget && other.from === this.from;
  }

  toDOM(view) {
    const separator = document.createElement('div');
    separator.className = 'cm-md-table-separator';
    separator.dataset.tableFrom = String(this.from);
    separator.setAttribute('aria-hidden', 'true');
    separator.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      view.dispatch({
        selection: { anchor: this.from },
        scrollIntoView: true
      });
      view.focus();
    });
    return separator;
  }
}

function addInlineDecorations(decorations, line, selected) {
  const protectedRanges = [];

  for (const match of line.text.matchAll(/(!?)\[([^\]\n]+)\]\(([^)\n]+)\)/g)) {
    const start = line.from + match.index;
    const prefixLength = match[1] ? 2 : 1;
    const textStart = start + prefixLength;
    const textEnd = textStart + match[2].length;
    const destinationStart = textEnd + 2;
    const destinationEnd = destinationStart + match[3].length;
    const end = destinationEnd + 1;

    addSyntax(decorations, start, textStart, selected);
    addMark(decorations, textStart, textEnd, linkDecoration);
    addSyntax(decorations, textEnd, destinationStart, selected);
    addSyntax(decorations, destinationStart, destinationEnd, selected);
    addSyntax(decorations, destinationEnd, end, selected);
    protectedRanges.push({ from: start, to: end });
  }

  for (const match of line.text.matchAll(/(?<!\*)\*\*([^*\n]+)\*\*(?!\*)/g)) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (overlapsRanges(start, end, protectedRanges)) continue;
    addSyntax(decorations, start, start + 2, selected);
    addMark(decorations, start + 2, start + 2 + match[1].length, strongDecoration);
    addSyntax(
      decorations,
      start + 2 + match[1].length,
      start + 4 + match[1].length,
      selected
    );
  }

  for (const match of line.text.matchAll(/(?<!\*)\*([^*\n]+)\*(?!\*)/g)) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (overlapsRanges(start, end, protectedRanges)) continue;
    addSyntax(decorations, start, start + 1, selected);
    addMark(decorations, start + 1, start + 1 + match[1].length, emphasisDecoration);
    addSyntax(
      decorations,
      start + 1 + match[1].length,
      start + 2 + match[1].length,
      selected
    );
  }

  for (const match of line.text.matchAll(/~~([^~\n]+)~~/g)) {
    const start = line.from + match.index;
    const end = start + match[0].length;
    if (overlapsRanges(start, end, protectedRanges)) continue;
    addSyntax(decorations, start, start + 2, selected);
    addMark(
      decorations,
      start + 2,
      start + 2 + match[1].length,
      strikethroughDecoration
    );
    addSyntax(
      decorations,
      start + 2 + match[1].length,
      end,
      selected
    );
  }

  for (const match of line.text.matchAll(/`([^`\n]+)`/g)) {
    const start = line.from + match.index;
    const contentStart = start + 1;
    const contentEnd = contentStart + match[1].length;
    const end = contentEnd + 1;
    if (overlapsRanges(start, end, protectedRanges)) continue;
    addSyntax(decorations, start, contentStart, selected);
    addMark(decorations, contentStart, contentEnd, inlineCodeDecoration);
    addSyntax(decorations, contentEnd, end, selected);
  }
}

function addListDecoration(decorations, line, selected) {
  const task = line.text.match(/^(\s*)([-+*])(\s+)(\[[ xX]\])\s+/);
  const unordered = task ? null : line.text.match(/^(\s*)([-+*])(\s+)/);
  const ordered = task || unordered
    ? null
    : line.text.match(/^(\s*)(\d+[.)])(\s+)/);
  const match = task ?? unordered ?? ordered;
  if (!match) return;

  const marker = task
    ? (task[4].toLowerCase() === '[x]' ? '☑' : '☐')
    : unordered
      ? '•'
      : ordered[2];
  addSyntax(
    decorations,
    line.from + match[1].length,
    line.from + match[0].length,
    selected
  );
  decorations.push(
    Decoration.line({
      class: 'cm-md-list-item',
      attributes: { 'data-list-marker': marker }
    }).range(line.from)
  );
}

function offsetInSelectionRanges(state, from, to) {
  return state.selection.ranges.some(
    (range) => range.from <= to && range.to >= from
  );
}

function fencedCodeInfo(state, visibleFromLine, visibleToLine) {
  const result = { codeLines: new Set(), fenceLines: new Set() };
  let fence = '';

  for (let lineNumber = 1; lineNumber < visibleFromLine; lineNumber += 1) {
    const text = state.doc.line(lineNumber).text;
    const match = text.match(/^\s*(```|~~~)/);
    if (match) {
      fence = fence ? '' : match[1];
    }
  }

  for (let lineNumber = visibleFromLine; lineNumber <= visibleToLine; lineNumber += 1) {
    const text = state.doc.line(lineNumber).text;
    const match = text.match(/^\s*(```|~~~)/);
    if (match) {
      result.fenceLines.add(lineNumber);
      if (!fence) {
        fence = match[1];
      } else if (match[1] === fence) {
        fence = '';
      }
    } else if (fence) {
      result.codeLines.add(lineNumber);
    }
  }

  return result;
}

function buildDecorations(view, mode) {
  if (
    !shouldEnableInstantPreview({
      lineCount: view.state.doc.lines,
      length: view.state.doc.length,
      mode
    })
  ) {
    return Decoration.none;
  }

  const decorations = [];
  const state = view.state;
  const tableLines = tableLineMap(instantTableBlocks(state));
  const ranges = view.visibleRanges.length
    ? view.visibleRanges
    : [{ from: 0, to: Math.min(state.doc.length, 1) }];

  for (const range of ranges) {
    const fromLine = state.doc.lineAt(range.from).number;
    const toLine = state.doc.lineAt(Math.max(range.from, range.to - 1)).number;
    const codeInfo = fencedCodeInfo(state, fromLine, toLine);

    for (let number = fromLine; number <= toLine; number += 1) {
      const line = state.doc.line(number);
      const selected = offsetInSelectionRanges(state, line.from, line.to);
      const tableLine = tableLines.get(number);

      if (tableLine) {
        if (tableLine.role === 'delimiter') {
          if (selected) {
            decorations.push(tableSourceRowDecoration.range(line.from));
          }
          continue;
        }

        if (selected) {
          decorations.push(tableSourceRowDecoration.range(line.from));
        } else {
          addTableRowDecorations(decorations, line, tableLine);
          continue;
        }
      }

      if (selected) {
        decorations.push(Decoration.line({ class: 'cm-md-cursor-context' }).range(line.from));
      }

      if (codeInfo.fenceLines.has(number)) {
        addSyntax(decorations, line.from, line.to, selected);
        decorations.push(codeLineDecoration.range(line.from));
        continue;
      }

      if (codeInfo.codeLines.has(number)) {
        decorations.push(codeLineDecoration.range(line.from));
        continue;
      }

      const heading = line.text.match(/^(#{1,6})(?:\s+|$)/);
      if (heading) {
        decorations.push(headingDecoration[heading[1].length - 1].range(line.from));
        addSyntax(decorations, line.from, line.from + heading[0].length, selected);
      }

      const blockquote = line.text.match(/^(\s*>)(\s?)/);
      if (blockquote) {
        decorations.push(blockquoteDecoration.range(line.from));
        addSyntax(
          decorations,
          line.from,
          line.from + blockquote[0].length,
          selected
        );
      }

      addListDecoration(decorations, line, selected);
      addInlineDecorations(decorations, line, selected);
    }
  }

  return Decoration.set(decorations, true);
}

// The separator widget is hidden while the cursor sits on its delimiter row,
// so this output depends on the document *and* the cursor. The table rows come
// from the cached scan, which keeps a cursor-only rebuild at O(tables).
function instantBlockDecorations(getMode) {
  return StateField.define({
    create(state) {
      return buildBlockDecorations(state, getMode());
    },
    update(decorations, transaction) {
      if (
        transaction.docChanged ||
        transaction.selection !== undefined ||
        transaction.reconfigured
      ) {
        return buildBlockDecorations(transaction.state, getMode());
      }
      return decorations.map(transaction.changes);
    },
    provide: (field) => EditorView.decorations.from(field)
  });
}

function buildBlockDecorations(state, mode) {
  if (
    !shouldEnableInstantPreview({
      lineCount: state.doc.lines,
      length: state.doc.length,
      mode
    })
  ) {
    return Decoration.none;
  }

  const decorations = [];
  for (const table of instantTableBlocks(state)) {
    const delimiterLine = state.doc.line(table.fromLine + 1);
    if (offsetInSelectionRanges(state, delimiterLine.from, delimiterLine.to)) {
      continue;
    }
    decorations.push(
      Decoration.replace({
        widget: new TableSeparatorWidget(delimiterLine.from),
        block: true
      }).range(delimiterLine.from, delimiterLine.to)
    );
  }

  return Decoration.set(decorations);
}

function exitTableEditing(view, mode) {
  if (mode !== 'instant') return false;

  const selection = view.state.selection.main;
  const table = instantTableBlocks(view.state).find(
    (block) => selection.from <= block.to && selection.to >= block.from
  );
  if (!table) return false;

  const targetLine =
    table.toLine < view.state.doc.lines
      ? view.state.doc.line(table.toLine + 1)
      : view.state.doc.line(table.fromLine);

  view.dispatch({
    selection: { anchor: targetLine.from },
    scrollIntoView: true
  });
  view.focus();
  return true;
}

export function createInstantPreview({ getMode = () => 'instant' } = {}) {
  return [
    keymap.of([
      {
        key: 'Escape',
        run: (view) => {
          const enabled = shouldEnableInstantPreview({
            lineCount: view.state.doc.lines,
            length: view.state.doc.length,
            mode: getMode()
          });
          // Without the row decorations there is no table to leave, so Escape
          // must fall through to the app-level handler.
          return enabled ? exitTableEditing(view, getMode()) : false;
        }
      }
    ]),
    ViewPlugin.fromClass(
      class {
        constructor(view) {
          this.decorations = buildDecorations(view, getMode());
        }

        update(update) {
          if (
            update.docChanged ||
            update.selectionSet ||
            update.viewportChanged ||
            update.transactions.some((transaction) => transaction.reconfigured)
          ) {
            this.decorations = buildDecorations(update.view, getMode());
          }
        }
      },
      {
        decorations: (plugin) => plugin.decorations
      }
    ),
    tableBlocksField,
    instantBlockDecorations(getMode)
  ];
}

export const instantPreviewTheme = EditorView.baseTheme({
  '.cm-md-mark': { color: 'var(--fucktypora-editor-marker, #9a8d80)' },
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-emphasis': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through' },
  '.cm-md-inline-code': {
    fontFamily: 'Consolas, "SFMono-Regular", monospace',
    background: 'var(--fucktypora-inline-code-bg, rgba(120, 100, 80, 0.10))',
    borderRadius: '3px'
  },
  '.cm-md-link': { color: 'var(--fucktypora-link, #9a5a19)', textDecoration: 'underline' },
  '.cm-md-blockquote': { borderLeft: '3px solid var(--fucktypora-accent, #c88a3d)' },
  '.cm-md-code-line': {
    fontFamily: 'Consolas, "SFMono-Regular", monospace',
    background: 'var(--fucktypora-code-bg, rgba(51, 43, 35, 0.055))'
  },
  '.cm-line.cm-md-table-line': {
    display: 'flex',
    alignItems: 'stretch',
    width: '100%',
    margin: '0',
    padding: '0',
    borderLeft: '1px solid var(--fucktypora-border, #ddd3c6)',
    fontSize: '0.94em',
    lineHeight: '1.55',
    boxSizing: 'border-box'
  },
  '.cm-line.cm-md-table-header-row': {
    borderTop: '1px solid var(--fucktypora-border, #ddd3c6)'
  },
  '.cm-line.cm-md-table-body-row': {
    borderBottom: '1px solid var(--fucktypora-border, #ddd3c6)'
  },
  '.cm-line.cm-md-table-striped-row': {
    background: 'var(--fucktypora-table-row, rgba(120, 100, 80, 0.025))'
  },
  '.cm-md-table-line .cm-md-table-cell': {
    flex: '1 1 0',
    minWidth: '0',
    boxSizing: 'border-box',
    padding: '8px 12px',
    borderRight: '1px solid var(--fucktypora-border, #ddd3c6)',
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap'
  },
  '.cm-md-table-line .cm-md-table-header-cell': {
    background: 'var(--fucktypora-table-head, rgba(120, 100, 80, 0.07))',
    fontWeight: '650'
  },
  '.cm-line.cm-md-table-source-row': {
    padding: '2px 2px',
    background: 'var(--fucktypora-table-edit-bg, rgba(196, 139, 72, 0.075))',
    boxShadow: 'inset 0 0 0 1px var(--fucktypora-border, #ddd3c6)',
    boxSizing: 'border-box'
  },
  '.cm-md-table-separator': {
    width: '100%',
    height: '1px',
    borderLeft: '1px solid var(--fucktypora-border, #ddd3c6)',
    borderRight: '1px solid var(--fucktypora-border, #ddd3c6)',
    background: 'var(--fucktypora-border, #ddd3c6)',
    boxSizing: 'border-box'
  }
});
