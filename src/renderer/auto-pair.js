import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';

export const AUTO_PAIR_MAP = Object.freeze({
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  '`': '`',
  '（': '）',
  '「': '」',
  '《': '》'
});

const CLOSING_CHARS = new Set(Object.values(AUTO_PAIR_MAP));
const SYMMETRIC_PAIRS = new Set(['"', '`']);

function handleAutoPairInput(view, from, to, text) {
  if (from !== to || view.state.readOnly || text.length !== 1) {
    return false;
  }

  const nextChar =
    from < view.state.doc.length ? view.state.sliceDoc(from, from + 1) : '';
  if (CLOSING_CHARS.has(text) && nextChar === text) {
    view.dispatch({
      selection: { anchor: from + 1 },
      scrollIntoView: true
    });
    return true;
  }

  if (!Object.hasOwn(AUTO_PAIR_MAP, text)) {
    return false;
  }

  if (SYMMETRIC_PAIRS.has(text) && from > 0) {
    const prevChar = view.state.sliceDoc(from - 1, from);
    if (/[A-Za-z0-9]/u.test(prevChar) || prevChar === text) {
      return false;
    }
  }

  const close = AUTO_PAIR_MAP[text];
  view.dispatch({
    changes: { from, to, insert: `${text}${close}` },
    selection: { anchor: from + 1 },
    scrollIntoView: true
  });
  return true;
}

function handleAutoPairBackspace(view) {
  if (
    view.state.readOnly ||
    view.state.selection.ranges.length !== 1 ||
    !view.state.selection.main.empty
  ) {
    return false;
  }

  const pos = view.state.selection.main.from;
  if (pos <= 0 || pos >= view.state.doc.length) {
    return false;
  }

  const before = view.state.sliceDoc(pos - 1, pos);
  const after = view.state.sliceDoc(pos, pos + 1);
  if (AUTO_PAIR_MAP[before] !== after) {
    return false;
  }

  view.dispatch({
    changes: { from: pos - 1, to: pos + 1, insert: '' },
    selection: { anchor: pos - 1 },
    scrollIntoView: true
  });
  return true;
}

export function createAutoPairExtension(enabled = true) {
  if (!enabled) return [];
  return [
    EditorView.inputHandler.of(handleAutoPairInput),
    Prec.high(keymap.of([{ key: 'Backspace', run: handleAutoPairBackspace }]))
  ];
}
