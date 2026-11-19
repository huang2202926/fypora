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
const markDecoration = Decoration.mark({ class: 'cm-md-mark' });
const strongDecoration = Decoration.mark({ class: 'cm-md-strong' });
const emphasisDecoration = Decoration.mark({ class: 'cm-md-emphasis' });
const inlineCodeDecoration = Decoration.mark({ class: 'cm-md-inline-code' });
const linkDecoration = Decoration.mark({ class: 'cm-md-link' });

function addMark(decorations, from, to, decoration) {
  if (to > from) {
    decorations.push(decoration.range(from, to));
  }
}

function addDelimitedMarks(decorations, line, pattern, decoration, markerLength) {
  for (const match of line.text.matchAll(pattern)) {
    const start = line.from + match.index;
    const contentStart = start + markerLength;
    const contentEnd = contentStart + match[1].length;
    const end = contentEnd + markerLength;

    addMark(decorations, start, contentStart, markDecoration);
    addMark(decorations, contentStart, contentEnd, decoration);
    addMark(decorations, contentEnd, end, markDecoration);
  }
}

function addInlineDecorations(decorations, line) {
  for (const match of line.text.matchAll(/(?<!\*)\*\*([^*\n]+)\*\*(?!\*)/g)) {
    const start = line.from + match.index;
    addMark(decorations, start, start + 2, markDecoration);
    addMark(decorations, start + 2, start + 2 + match[1].length, strongDecoration);
    addMark(decorations, start + 2 + match[1].length, start + 4 + match[1].length, markDecoration);
  }

  for (const match of line.text.matchAll(/(?<!\*)\*([^*\n]+)\*(?!\*)/g)) {
    const start = line.from + match.index;
    addMark(decorations, start, start + 1, markDecoration);
    addMark(decorations, start + 1, start + 1 + match[1].length, emphasisDecoration);
    addMark(decorations, start + 1 + match[1].length, start + 2 + match[1].length, markDecoration);
  }

  addDelimitedMarks(decorations, line, /`([^`\n]+)`/g, inlineCodeDecoration, 1);

  for (const match of line.text.matchAll(/\[([^\]\n]+)\]\(([^)\n]+)\)/g)) {
    const start = line.from + match.index;
    const linkStart = start + 1;
    const linkEnd = linkStart + match[1].length;
    addMark(decorations, start, start + match[0].length, linkDecoration);
    addMark(decorations, linkStart, linkEnd, markDecoration);
  }
}

function offsetInSelectionRanges(state, from, to) {
  return state.selection.ranges.some(
    (range) => range.from <= to && range.to >= from
  );
}

function fencedCodeLineSet(state, visibleFromLine, visibleToLine) {
  const result = new Set();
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
      result.add(lineNumber);
      if (!fence) {
        fence = match[1];
      } else if (match[1] === fence) {
        fence = '';
      }
    } else if (fence) {
      result.add(lineNumber);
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
    const codeLines = fencedCodeLineSet(state, fromLine, toLine);

    for (let number = fromLine; number <= toLine; number += 1) {
      const line = state.doc.line(number);
      const selected = offsetInSelectionRanges(state, line.from, line.to);

      if (selected) {
        decorations.push(Decoration.line({ class: 'cm-md-cursor-context' }).range(line.from));
      }

      if (codeLines.has(number)) {
        decorations.push(codeLineDecoration.range(line.from));
        continue;
      }

      const heading = line.text.match(/^(#{1,6})(?:\s+|$)/);
      if (heading) {
        decorations.push(headingDecoration[heading[1].length - 1].range(line.from));
        addMark(decorations, line.from, line.from + heading[1].length, markDecoration);
      }

      if (/^\s*>/.test(line.text)) {
        decorations.push(blockquoteDecoration.range(line.from));
        const markerStart = line.text.indexOf('>');
        addMark(decorations, line.from + markerStart, line.from + markerStart + 1, markDecoration);
      }

      addInlineDecorations(decorations, line);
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
