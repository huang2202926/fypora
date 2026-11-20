import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';

export const INSTANT_PREVIEW_MAX_LINES = 5000;
export const INSTANT_PREVIEW_MAX_CHARS = 250_000;

export function shouldEnableInstantPreview({
  lineCount = 0,
  length = 0,
  mode = 'instant'
} = {}) {
  return (
    mode !== 'source' &&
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

export function createInstantPreview({ getMode = () => 'instant' } = {}) {
  return ViewPlugin.fromClass(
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
  );
}

export const instantPreviewTheme = EditorView.baseTheme({
  '.cm-md-mark': { color: 'var(--inkstone-editor-marker, #9a8d80)' },
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-emphasis': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through' },
  '.cm-md-inline-code': {
    fontFamily: 'Consolas, "SFMono-Regular", monospace',
    background: 'var(--inkstone-inline-code-bg, rgba(120, 100, 80, 0.10))',
    borderRadius: '3px'
  },
  '.cm-md-link': { color: 'var(--inkstone-link, #9a5a19)', textDecoration: 'underline' },
  '.cm-md-blockquote': { borderLeft: '3px solid var(--inkstone-accent, #c88a3d)' },
  '.cm-md-code-line': {
    fontFamily: 'Consolas, "SFMono-Regular", monospace',
    background: 'var(--inkstone-code-bg, rgba(51, 43, 35, 0.055))'
  }
});
