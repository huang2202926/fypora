import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { createAutoPairExtension } from '../../src/renderer/auto-pair.js';
import { createEditor } from '../../src/renderer/editor.js';

afterEach(() => {
  document.body.replaceChildren();
});

function typeText(view, text) {
  const { from, to } = view.state.selection.main;
  const handlers = view.state.facet(EditorView.inputHandler);
  const handled = handlers.some((handler) => handler(view, from, to, text));
  if (!handled) {
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length }
    });
  }
}

describe('auto-pair extension', () => {
  it('auto-closes brackets and quotes and overtypes closing chars', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const editor = createEditor({ parent, initialValue: '', autoPair: true });

    // Instant mode starts read-only, so auto-pair input handler declines to act.
    const handlers = editor.view.state.facet(EditorView.inputHandler);
    expect(handlers.some((handler) => handler(editor.view, 0, 0, '('))).toBe(false);

    editor.setEditing(true);
    typeText(editor.view, '(');
    expect(editor.getValue()).toBe('()');
    expect(editor.view.state.selection.main.anchor).toBe(1);

    typeText(editor.view, 'a');
    expect(editor.getValue()).toBe('(a)');
    expect(editor.view.state.selection.main.anchor).toBe(2);

    typeText(editor.view, ')');
    expect(editor.getValue()).toBe('(a)');
    expect(editor.view.state.selection.main.anchor).toBe(3);

    editor.destroy();
  });

  it('supports Chinese punctuation pairs and avoids breaking triple backticks', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const editor = createEditor({ parent, initialValue: '', autoPair: true });
    editor.setEditing(true);

    typeText(editor.view, '「');
    expect(editor.getValue()).toBe('「」');

    editor.setValue('``');
    editor.view.dispatch({ selection: { anchor: 2 } });
    typeText(editor.view, '`');
    expect(editor.getValue()).toBe('```');

    editor.destroy();
  });

  it('can be toggled off dynamically via setAutoPair', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const editor = createEditor({ parent, initialValue: '', autoPair: true });
    editor.setEditing(true);

    editor.setAutoPair(false);
    typeText(editor.view, '[');
    expect(editor.getValue()).toBe('[');

    editor.setAutoPair(true);
    typeText(editor.view, '[');
    expect(editor.getValue()).toBe('[[]');

    editor.destroy();
  });

  it('deletes an empty pair on Backspace when enabled', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: '()',
        selection: { anchor: 1 },
        extensions: [createAutoPairExtension(true)]
      })
    });

    const keyDown = new KeyboardEvent('keydown', {
      key: 'Backspace',
      bubbles: true,
      cancelable: true
    });
    view.contentDOM.dispatchEvent(keyDown);
    expect(view.state.doc.toString()).toBe('');

    view.destroy();
  });
});
