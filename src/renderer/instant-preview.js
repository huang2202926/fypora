import { StateField } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap
} from '@codemirror/view';
import { renderMermaidSvg } from './mermaid-renderer.js';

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

function findMarkdownBlocks(doc) {
  const blocks = [];
  const images = [];
  const mermaidBlocks = [];
  const fenceLines = new Set();
  const codeLines = new Set();
  let fence = null;
  let lineNumber = 1;

  while (lineNumber <= doc.lines) {
    const line = doc.line(lineNumber);
    const fenceMatch = line.text.match(/^ {0,3}(`{3,}|~{3,})/);

    if (fenceMatch) {
      const marker = fenceMatch[1];
      fenceLines.add(lineNumber);
      if (fence === null) {
        const language =
          line.text
            .slice(fenceMatch[0].length)
            .trim()
            .split(/\s+/u)[0]
            ?.toLowerCase() || '';
        fence = {
          character: marker[0],
          length: marker.length,
          language,
          fromLine: lineNumber,
          from: line.from
        };
      } else if (
        marker[0] === fence.character &&
        marker.length >= fence.length
      ) {
        if (fence.language === 'mermaid') {
          const sourceStart =
            fence.fromLine + 1 <= lineNumber - 1
              ? doc.line(fence.fromLine + 1).from
              : line.from;
          const sourceEnd =
            fence.fromLine + 1 <= lineNumber - 1
              ? doc.line(lineNumber - 1).to
              : sourceStart;
          mermaidBlocks.push({
            from: fence.from,
            to: line.to,
            fromLine: fence.fromLine,
            toLine: lineNumber,
            source: doc.sliceString(sourceStart, sourceEnd)
          });
        }
        fence = null;
      }
      lineNumber += 1;
      continue;
    }

    if (fence !== null) {
      codeLines.add(lineNumber);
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

    const image = IMAGE_LINE_PATTERN.exec(line.text);
    if (image) {
      images.push({
        from: line.from,
        to: line.to,
        line: lineNumber,
        alt: image[1],
        source: image[2] ?? image[3]
      });
    }

    lineNumber += 1;
  }

  return { tables: blocks, fenceLines, codeLines, images, mermaidBlocks };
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

  scan() {
    // An empty scan is still a scan, so a found-nothing result is cached too.
    if (!this.value) {
      this.value = findMarkdownBlocks(this.doc);
    }
    return this.value;
  }

  blocks() {
    return this.scan().tables;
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
  return cache ? cache.blocks() : findMarkdownBlocks(state.doc).tables;
}

export function instantBlockScan(state) {
  const cache = state.field(tableBlocksField, false);
  return cache
    ? cache.scan()
    : findMarkdownBlocks(state.doc);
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
      if (view.state.readOnly) return;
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
    const linkMark = match[1]
      ? linkDecoration
      : Decoration.mark({
          class: 'cm-md-link',
          attributes: {
            'data-link-href': match[3],
            title: '按住 Ctrl 点击打开链接'
          }
        });
    addMark(decorations, textStart, textEnd, linkMark);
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

class MarkdownImageWidget extends WidgetType {
  constructor({ alt, source, resolveImageSource }) {
    super();
    this.alt = alt;
    this.source = source;
    this.resolveImageSource = resolveImageSource;
  }

  eq(other) {
    return (
      other instanceof MarkdownImageWidget &&
      other.alt === this.alt &&
      other.source === this.source
    );
  }

  toDOM() {
    const figure = document.createElement('figure');
    figure.className = 'cm-md-image';
    figure.dataset.imageSource = this.source;

    const image = document.createElement('img');
    image.alt = this.alt;
    image.loading = 'lazy';
    image.draggable = false;
    image.addEventListener('error', () => {
      figure.classList.add('is-broken');
    });
    figure.append(image);

    if (this.alt) {
      const caption = document.createElement('figcaption');
      caption.textContent = this.alt;
      figure.append(caption);
    }

    Promise.resolve(
      typeof this.resolveImageSource === 'function'
        ? this.resolveImageSource(this.source)
        : this.source
    )
      .then((resolved) => {
        if (resolved) {
          image.src = resolved;
        } else {
          figure.classList.add('is-broken');
        }
      })
      .catch(() => {
        figure.classList.add('is-broken');
      });

    return figure;
  }
}

const IMAGE_LINE_PATTERN =
  /^ {0,3}!\[([^\]]*)\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\s*\)\s*$/u;

class TaskCheckboxWidget extends WidgetType {
  constructor({ checked, prefix, from, to }) {
    super();
    this.checked = checked;
    this.prefix = prefix;
    this.from = from;
    this.to = to;
  }

  eq(other) {
    return (
      other instanceof TaskCheckboxWidget &&
      other.checked === this.checked &&
      other.prefix === this.prefix &&
      other.from === this.from &&
      other.to === this.to
    );
  }

  toDOM(view) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-md-task-checkbox';
    input.checked = this.checked;
    input.setAttribute(
      'aria-label',
      this.checked ? '标记为未完成' : '标记为已完成'
    );
    input.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    input.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const next = this.checked
        ? this.prefix.replace(/\[[xX]\]/u, '[ ]')
        : this.prefix.replace(/\[[ xX]\]/u, '[x]');
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: next }
      });
      if (!view.state.readOnly) view.focus();
    });
    return input;
  }

  ignoreEvent() {
    return true;
  }
}

function listIndentWidth(whitespace) {
  return String(whitespace ?? '').replace(/\t/gu, '    ').length;
}

function addListDecoration(decorations, line, selected) {
  const task = line.text.match(/^([ \t]*)([-+*])([ \t]+)(\[[ xX]\](?:[ \t]+|$))/);
  const unordered = task ? null : line.text.match(/^([ \t]*)([-+*])([ \t]+)/);
  const ordered = task || unordered
    ? null
    : line.text.match(/^([ \t]*)(\d+[.)])([ \t]+)/);
  const match = task ?? unordered ?? ordered;
  if (!match) return;

  const indent = listIndentWidth(match[1]);
  const marker = task
    ? ''
    : unordered
      ? '•'
      : ordered[2];
  const markerStart = line.from + match[1].length;
  const markerEnd = line.from + match[0].length;

  if (task && !selected) {
    decorations.push(
      Decoration.replace({
        widget: new TaskCheckboxWidget({
          checked: task[4].toLowerCase().startsWith('[x]'),
          prefix: match[0],
          from: line.from,
          to: markerEnd
        })
      }).range(line.from, markerEnd)
    );
  } else {
    addSyntax(decorations, markerStart, markerEnd, selected);
    if (!selected) {
      addSyntax(decorations, line.from, markerStart, false);
    }
  }

  decorations.push(
    Decoration.line({
      class: selected
        ? 'cm-md-list-item cm-md-list-source'
        : 'cm-md-list-item',
      attributes: {
        'data-list-marker': marker,
        style: `--list-indent: ${selected ? 0 : indent}`
      }
    }).range(line.from)
  );
}

function isThematicBreak(state, lineNumber, text) {
  if (!/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/u.test(text)) {
    return false;
  }
  // "---" under a paragraph is a setext heading in Markdown, not a rule.
  if (lineNumber <= 1) return true;
  const previous = state.doc.line(lineNumber - 1).text;
  return previous.trim() === '';
}

function offsetInSelectionRanges(state, from, to) {
  return state.selection.ranges.some(
    (range) => range.from <= to && range.to >= from
  );
}

function buildDecorations(view, mode, resolveImageSource) {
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
  const blockScan = instantBlockScan(state);
  const tableLines = tableLineMap(blockScan.tables);
  const ranges = view.visibleRanges.length
    ? view.visibleRanges
    : [{ from: 0, to: Math.min(state.doc.length, 1) }];

  for (const range of ranges) {
    const fromLine = state.doc.lineAt(range.from).number;
    const toLine = state.doc.lineAt(Math.max(range.from, range.to - 1)).number;

    for (let number = fromLine; number <= toLine; number += 1) {
      const line = state.doc.line(number);
      const selected =
        !state.readOnly && offsetInSelectionRanges(state, line.from, line.to);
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

      if (blockScan.fenceLines.has(number)) {
        addSyntax(decorations, line.from, line.to, selected);
        decorations.push(codeLineDecoration.range(line.from));
        continue;
      }

      if (blockScan.codeLines.has(number)) {
        decorations.push(codeLineDecoration.range(line.from));
        continue;
      }

      if (isThematicBreak(state, number, line.text)) {
        if (selected) {
          decorations.push(Decoration.line({ class: 'cm-md-hr-source' }).range(line.from));
        } else {
          addSyntax(decorations, line.from, line.to, false);
          decorations.push(Decoration.line({ class: 'cm-md-hr' }).range(line.from));
        }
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

function buildImageDecorations(state, mode, resolveImageSource) {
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
  for (const image of instantBlockScan(state).images) {
    const line = state.doc.line(image.line);
    if (!state.readOnly && offsetInSelectionRanges(state, line.from, line.to)) {
      continue;
    }
    decorations.push(
      Decoration.replace({
        block: true,
        widget: new MarkdownImageWidget({
          alt: image.alt,
          source: image.source,
          resolveImageSource
        })
      }).range(line.from, line.to)
    );
  }
  return Decoration.set(decorations);
}

function instantImageDecorations(getMode, resolveImageSource) {
  return StateField.define({
    create(state) {
      return buildImageDecorations(state, getMode(), resolveImageSource);
    },
    update(decorations, transaction) {
      if (
        transaction.docChanged ||
        transaction.selection !== undefined ||
        transaction.reconfigured
      ) {
        return buildImageDecorations(
          transaction.state,
          getMode(),
          resolveImageSource
        );
      }
      return decorations.map(transaction.changes);
    },
    provide: (field) => EditorView.decorations.from(field)
  });
}

class MermaidDiagramWidget extends WidgetType {
  constructor({ source, theme, from, to, renderMermaid }) {
    super();
    this.source = source;
    this.theme = theme;
    this.from = from;
    this.to = to;
    this.renderMermaid = renderMermaid;
  }

  eq(other) {
    return (
      other instanceof MermaidDiagramWidget &&
      other.source === this.source &&
      other.theme === this.theme &&
      other.from === this.from &&
      other.to === this.to
    );
  }

  toDOM(view) {
    const container = document.createElement('div');
    container.className = 'cm-md-mermaid';
    container.dataset.mermaidFrom = String(this.from);
    container.setAttribute('role', 'button');
    container.tabIndex = 0;
    container.setAttribute('aria-label', 'Mermaid 流程图（点击编辑源码）');

    const hint = document.createElement('span');
    hint.className = 'cm-md-mermaid-hint';
    hint.textContent = '双击编辑源码';

    const body = document.createElement('div');
    body.className = 'cm-md-mermaid-body';
    const loading = document.createElement('p');
    loading.className = 'cm-md-mermaid-loading';
    loading.textContent = '正在渲染流程图…';
    body.append(loading);

    container.append(hint, body);

    const enterEditMode = (event) => {
      if (view.state.readOnly) return;
      event.preventDefault();
      event.stopPropagation();
      const targetPos = Math.min(this.from + 3, view.state.doc.length);
      view.dispatch({
        selection: { anchor: targetPos },
        scrollIntoView: true
      });
      view.focus();
    };

    container.addEventListener('mousedown', enterEditMode);
    container.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        enterEditMode(event);
      }
    });

    const renderer =
      typeof this.renderMermaid === 'function'
        ? this.renderMermaid
        : renderMermaidSvg;

    Promise.resolve(renderer(this.source, { theme: this.theme }))
      .then((result) => {
        if (result?.ok && result.svg) {
          container.classList.add('is-rendered');
          body.innerHTML = result.svg;
          return;
        }
        container.classList.add('is-error');
        body.replaceChildren();
        const note = document.createElement('p');
        note.className = 'mermaid-error-note';
        note.textContent = `流程图渲染失败：${result?.error || '语法错误'}`;
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = this.source;
        pre.append(code);
        body.append(note, pre);
      })
      .catch((error) => {
        container.classList.add('is-error');
        body.replaceChildren();
        const note = document.createElement('p');
        note.className = 'mermaid-error-note';
        note.textContent = `流程图渲染失败：${String(error?.message || error)}`;
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = this.source;
        pre.append(code);
        body.append(note, pre);
      });

    return container;
  }

  ignoreEvent(event) {
    if (event.type === 'dblclick') return false;
    return (
      event.type === 'mousedown' ||
      event.type === 'click' ||
      event.type === 'keydown'
    );
  }
}

function buildMermaidDecorations(state, mode, theme, renderMermaid) {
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
  for (const block of instantBlockScan(state).mermaidBlocks) {
    if (!state.readOnly && offsetInSelectionRanges(state, block.from, block.to)) {
      continue;
    }
    decorations.push(
      Decoration.replace({
        block: true,
        widget: new MermaidDiagramWidget({
          source: block.source,
          theme,
          from: block.from,
          to: block.to,
          renderMermaid
        })
      }).range(block.from, block.to)
    );
  }
  return Decoration.set(decorations);
}

function instantMermaidDecorations(getMode, getTheme, renderMermaid) {
  return StateField.define({
    create(state) {
      return buildMermaidDecorations(state, getMode(), getTheme(), renderMermaid);
    },
    update(decorations, transaction) {
      if (
        transaction.docChanged ||
        transaction.selection !== undefined ||
        transaction.reconfigured
      ) {
        return buildMermaidDecorations(
          transaction.state,
          getMode(),
          getTheme(),
          renderMermaid
        );
      }
      return decorations.map(transaction.changes);
    },
    provide: (field) => EditorView.decorations.from(field)
  });
}

function exitMermaidEditing(view, mode) {
  if (mode !== 'instant' || view.state.readOnly) return false;
  const selection = view.state.selection.main;
  const block = instantBlockScan(view.state).mermaidBlocks.find(
    (entry) => selection.from <= entry.to && selection.to >= entry.from
  );
  if (!block) return false;

  const targetLine =
    block.toLine < view.state.doc.lines
      ? view.state.doc.line(block.toLine + 1)
      : block.fromLine > 1
        ? view.state.doc.line(block.fromLine - 1)
        : null;

  if (!targetLine) return false;
  view.dispatch({
    selection: { anchor: targetLine.from },
    scrollIntoView: true
  });
  view.focus();
  return true;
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
    if (
      !state.readOnly &&
      offsetInSelectionRanges(state, delimiterLine.from, delimiterLine.to)
    ) {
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

  if (view.state.readOnly) return false;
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

export function createInstantPreview({
  getMode = () => 'instant',
  getTheme = () => 'light',
  resolveImageSource = null,
  renderMermaid = renderMermaidSvg
} = {}) {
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
          return enabled
            ? exitTableEditing(view, getMode()) ||
                exitMermaidEditing(view, getMode())
            : false;
        }
      }
    ]),
    ViewPlugin.fromClass(
      class {
        constructor(view) {
          this.decorations = buildDecorations(view, getMode(), resolveImageSource);
        }

        update(update) {
          if (
            update.docChanged ||
            update.selectionSet ||
            update.viewportChanged ||
            update.transactions.some((transaction) => transaction.reconfigured)
          ) {
            this.decorations = buildDecorations(
              update.view,
              getMode(),
              resolveImageSource
            );
          }
        }
      },
      {
        decorations: (plugin) => plugin.decorations
      }
    ),
    tableBlocksField,
    instantBlockDecorations(getMode),
    instantImageDecorations(getMode, resolveImageSource),
    instantMermaidDecorations(getMode, getTheme, renderMermaid)
  ];
}

export const instantPreviewTheme = EditorView.baseTheme({
  '.cm-md-mark': { color: 'var(--fucktypora-editor-marker, #636c76)' },
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-emphasis': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through' },
  '.cm-md-inline-code': {
    fontFamily: '"Cascadia Mono", Consolas, "SFMono-Regular", monospace',
    fontSize: '0.88em',
    background: 'var(--fucktypora-inline-code-bg, rgba(175, 184, 193, 0.22))',
    borderRadius: '4px'
  },
  '.cm-md-link': { color: 'var(--fucktypora-link, #1d4ed8)', textDecoration: 'underline' },
  '.cm-md-blockquote': {
    borderLeft: '4px solid var(--border-strong, #d1d5db)',
    backgroundColor: 'var(--hover, rgba(15, 23, 42, 0.035))'
  },
  '.cm-md-code-line': {
    fontFamily: '"Cascadia Mono", Consolas, "SFMono-Regular", monospace',
    fontSize: '0.9em',
    background: 'var(--fucktypora-code-bg, #f6f8fa)'
  },
  '.cm-line.cm-md-table-line': {
    display: 'flex',
    alignItems: 'stretch',
    width: '100%',
    margin: '0',
    padding: '0',
    borderLeft: '1px solid var(--fucktypora-border, #e5e7eb)',
    fontSize: '0.92em',
    lineHeight: '1.6',
    boxSizing: 'border-box'
  },
  '.cm-line.cm-md-table-header-row': {
    borderTop: '1px solid var(--fucktypora-border, #e5e7eb)'
  },
  '.cm-line.cm-md-table-body-row': {
    borderBottom: '1px solid var(--fucktypora-border, #e5e7eb)'
  },
  '.cm-line.cm-md-table-striped-row': {
    background: 'var(--fucktypora-table-row, #f9fafb)'
  },
  '.cm-md-table-line .cm-md-table-cell': {
    flex: '1 1 0',
    minWidth: '0',
    boxSizing: 'border-box',
    padding: '8px 14px',
    borderRight: '1px solid var(--fucktypora-border, #e5e7eb)',
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap'
  },
  '.cm-md-table-line .cm-md-table-header-cell': {
    background: 'var(--fucktypora-table-head, #f3f4f6)',
    fontWeight: '600'
  },
  '.cm-line.cm-md-table-source-row': {
    padding: '2px 2px',
    background: 'var(--fucktypora-table-edit-bg, rgba(37, 99, 235, 0.06))',
    boxShadow: 'inset 0 0 0 1px var(--fucktypora-border, #e5e7eb)',
    boxSizing: 'border-box'
  },
  '.cm-md-table-separator': {
    width: '100%',
    height: '1px',
    borderLeft: '1px solid var(--fucktypora-border, #e5e7eb)',
    borderRight: '1px solid var(--fucktypora-border, #e5e7eb)',
    background: 'var(--fucktypora-border, #e5e7eb)',
    boxSizing: 'border-box'
  }
});
