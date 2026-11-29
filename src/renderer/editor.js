import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers
} from '@codemirror/view';
import { insertLink, wrapSelection } from './commands.js';
import { editorHighlightStyle } from './editor-highlight.js';
import { createInstantPreview, instantPreviewTheme } from './instant-preview.js';

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--fucktypora-text, #29241f)',
    backgroundColor: 'transparent',
    fontSize: 'var(--fucktypora-editor-font-size, 17px)'
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'var(--fucktypora-editor-font, Georgia, "Noto Serif SC", serif)',
    lineHeight: '1.78',
    padding: '40px 0 120px'
  },
  '.cm-content': {
    maxWidth: 'var(--fucktypora-editor-measure, 760px)',
    margin: '0 auto',
    padding: '0 48px',
    caretColor: 'var(--fucktypora-accent, #b36f24)'
  },
  '.cm-line': { padding: '0 2px' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--fucktypora-muted, #887b6c)'
  },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  '.cm-selectionBackground': {
    backgroundColor: 'var(--fucktypora-selection, rgba(196, 139, 72, 0.24)) !important'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--fucktypora-accent, #b36f24)' },
  '.cm-md-heading-1': {
    fontSize: '2.05em',
    fontWeight: '700',
    lineHeight: '1.28',
    paddingTop: '0.7em',
    paddingBottom: '0.24em'
  },
  '.cm-md-heading-2': {
    fontSize: '1.62em',
    fontWeight: '700',
    lineHeight: '1.34',
    paddingTop: '0.55em',
    paddingBottom: '0.18em'
  },
  '.cm-md-heading-3': { fontSize: '1.32em', fontWeight: '650', lineHeight: '1.4' },
  '.cm-md-heading-4': { fontSize: '1.16em', fontWeight: '650' },
  '.cm-md-heading-5': { fontSize: '1.04em', fontWeight: '650' },
  '.cm-md-heading-6': { fontSize: '1em', fontWeight: '650' },
  '.cm-md-cursor-context .cm-md-mark': {
    color: 'var(--fucktypora-text, #29241f)',
    opacity: '0.9'
  }
});

const splitStateTheme = EditorView.theme({
  '&': { borderRight: '1px solid var(--fucktypora-border, #ddd3c6)' }
});

function editingExtensions(editing) {
  return [EditorView.editable.of(editing), EditorState.readOnly.of(!editing)];
}

function modeExtensions(mode) {
  const modeClass = EditorView.editorAttributes.of({
    class: `fucktypora-editor fucktypora-mode-${mode}`
  });

  if (mode === 'instant') {
    return [modeClass];
  }

  const split = mode === 'split' ? splitStateTheme : [];
  return [
    modeClass,
    lineNumbers(),
    highlightActiveLineGutter(),
    ...split
  ];
}

export function createEditor({
  parent,
  initialValue = '',
  onChange = () => {},
  onSelectionChange = () => {},
  onSave = () => {},
  resolveImageSource = null
}) {
  const mount = typeof parent === 'string' ? document.querySelector(parent) : parent;
  if (!mount) throw new Error('Editor mount element was not found');

  let mode = 'instant';
  // Instant mode opens as a rendered, read-only preview. Double-clicking the
  // body switches to editing; source and split modes are editable immediately.
  let editing = false;
  const modeCompartment = new Compartment();
  const instantCompartment = new Compartment();
  const editingCompartment = new Compartment();

  const saveKeymap = Prec.highest(
    keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          onSave();
          return true;
        }
      },
      {
        key: 'Mod-b',
        run: (view) => wrapSelection(view, '**', '粗体')
      },
      {
        key: 'Mod-i',
        run: (view) => wrapSelection(view, '*', '斜体')
      },
      {
        key: 'Mod-k',
        run: (view) => insertLink(view)
      }
    ])
  );

  const updateListener = EditorView.updateListener.of((update) => {
    if (update.docChanged) {
      onChange(update.state.doc.toString());
    }
    if (update.selectionSet || update.docChanged) {
      onSelectionChange(update.state.selection.main, update.docChanged);
    }
  });

  const createEditorState = (value) =>
    EditorState.create({
      doc: String(value ?? ''),
      extensions: [
        history(),
        drawSelection(),
        dropCursor(),
        highlightActiveLine(),
        EditorState.allowMultipleSelections.of(true),
        EditorView.lineWrapping,
        syntaxHighlighting(editorHighlightStyle, { fallback: true }),
        markdown({ codeLanguages: languages }),
        search({ top: true }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        saveKeymap,
        updateListener,
        editorTheme,
        instantPreviewTheme,
        instantCompartment.of(
          createInstantPreview({
            getMode: () => mode,
            resolveImageSource
          })
        ),
        modeCompartment.of(modeExtensions(mode)),
        editingCompartment.of(editingExtensions(editing))
      ]
    });

  const view = new EditorView({
    parent: mount,
    state: createEditorState(initialValue)
  });

  return {
    view,
    getValue: () => view.state.doc.toString(),
    setValue: (value) => {
      const nextValue = String(value ?? '');
      editing = mode !== 'instant';
      // A new document must never share undo history with the previous file.
      view.setState(createEditorState(nextValue));
      view.dispatch({
        selection: { anchor: 0 },
        scrollIntoView: true
      });
    },
    focus: () => view.focus(),
    setMode: (nextMode) => {
      if (!['instant', 'source', 'split'].includes(nextMode)) return;
      mode = nextMode;
      editing = mode !== 'instant';
      view.dispatch({
        effects: [
          modeCompartment.reconfigure(modeExtensions(mode)),
          instantCompartment.reconfigure(
            createInstantPreview({
              getMode: () => mode,
              resolveImageSource
            })
          ),
          editingCompartment.reconfigure(editingExtensions(editing))
        ]
      });
    },
    setEditing: (nextEditing) => {
      if (mode !== 'instant') return false;
      const next = Boolean(nextEditing);
      if (editing === next) return true;
      editing = next;
      view.dispatch({
        effects: editingCompartment.reconfigure(editingExtensions(editing))
      });
      return true;
    },
    isEditing: () => editing,
    destroy: () => view.destroy()
  };
}
