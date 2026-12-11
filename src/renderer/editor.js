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
import { createAutoPairExtension } from './auto-pair.js';
import {
  clearInlineFormatting,
  indentLines,
  insertCodeBlock,
  insertLineBelow,
  insertLink,
  insertTable,
  selectCurrentLine,
  setHeadingLevel,
  toggleBlockquote,
  toggleList,
  toggleTaskAtCursor,
  wrapSelection
} from './commands.js';
import { editorHighlightStyle } from './editor-highlight.js';
import { createInstantPreview, instantPreviewTheme } from './instant-preview.js';

const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--fucktypora-text, #24292f)',
    backgroundColor: 'transparent',
    fontSize: 'var(--fucktypora-editor-font-size, 16px)'
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily:
      'var(--fucktypora-editor-font, "Segoe UI", "Microsoft YaHei UI", sans-serif)',
    lineHeight: '1.75',
    padding: '32px 0 120px'
  },
  '.cm-content': {
    maxWidth: 'var(--fucktypora-editor-measure, 860px)',
    margin: '0 auto',
    padding: '0 36px',
    caretColor: 'var(--fucktypora-accent, #2563eb)'
  },
  '.cm-line': { padding: '0 2px' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--fucktypora-muted, #57606a)'
  },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  '.cm-selectionBackground': {
    backgroundColor: 'var(--fucktypora-selection, rgba(37, 99, 235, 0.16)) !important'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor': { borderLeftColor: 'var(--fucktypora-accent, #2563eb)' },
  '.cm-md-heading-1': {
    fontSize: '2em',
    fontWeight: '700',
    lineHeight: '1.28',
    letterSpacing: '-0.02em',
    paddingTop: '0.5em',
    paddingBottom: '0.28em',
    marginBottom: '0.35em',
    borderBottom: '1px solid var(--fucktypora-border, #e5e7eb)'
  },
  '.cm-md-heading-2': {
    fontSize: '1.52em',
    fontWeight: '700',
    lineHeight: '1.34',
    letterSpacing: '-0.015em',
    paddingTop: '0.6em',
    paddingBottom: '0.24em',
    marginBottom: '0.25em',
    borderBottom: '1px solid var(--fucktypora-border, #e5e7eb)'
  },
  '.cm-md-heading-3': {
    fontSize: '1.26em',
    fontWeight: '650',
    lineHeight: '1.4',
    paddingTop: '0.45em'
  },
  '.cm-md-heading-4': { fontSize: '1.1em', fontWeight: '650' },
  '.cm-md-heading-5': { fontSize: '1em', fontWeight: '650' },
  '.cm-md-heading-6': { fontSize: '0.94em', fontWeight: '650', color: 'var(--fucktypora-muted, #57606a)' },
  '.cm-md-cursor-context .cm-md-mark': {
    color: 'var(--fucktypora-text, #24292f)',
    opacity: '0.75'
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

const SEARCH_PHRASES = Object.freeze({
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全部选中',
  'match case': '区分大小写',
  regexp: '正则表达式',
  'by word': '全词匹配',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'Go to line': '跳转到行',
  go: '跳转',
  'current match': '当前匹配项',
  'on line': '位于第',
  'replaced match on line $': '已替换第 $ 行的匹配项',
  'replaced $ matches': '已替换 $ 处匹配项'
});

const SELECTION_WRAP_PAIRS = Object.freeze({
  '*': ['*', '*'],
  '~': ['~', '~'],
  '`': ['`', '`'],
  '[': ['[', ']'],
  '(': ['(', ')'],
  '"': ['"', '"']
});

function handleSelectionWrapInput(view, from, to, text) {
  if (from === to || view.state.readOnly) return false;
  const pair = SELECTION_WRAP_PAIRS[text];
  if (!pair) return false;

  const selected = view.state.sliceDoc(from, to);
  view.dispatch({
    changes: { from, to, insert: `${pair[0]}${selected}${pair[1]}` },
    selection: {
      anchor: from + pair[0].length,
      head: to + pair[0].length
    },
    scrollIntoView: true
  });
  return true;
}

function handleTabIndent(view, outdent = false) {
  if (view.state.readOnly) return false;
  const selection = view.state.selection.main;
  const line = view.state.doc.lineAt(selection.head);
  const isListLine = /^(\s*)(?:[-*+]|\d+[.)])\s+/.test(line.text);
  if (outdent || !selection.empty || isListLine) {
    return indentLines(view, outdent);
  }
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert: '  ' },
    selection: { anchor: selection.from + 2 },
    scrollIntoView: true
  });
  return true;
}

export function createEditor({
  parent,
  initialValue = '',
  autoPair = true,
  theme = 'light',
  onChange = () => {},
  onSelectionChange = () => {},
  onSave = () => {},
  resolveImageSource = null,
  renderMermaid = undefined
}) {
  const mount = typeof parent === 'string' ? document.querySelector(parent) : parent;
  if (!mount) throw new Error('Editor mount element was not found');

  let mode = 'instant';
  let editing = false;
  let autoPairEnabled = Boolean(autoPair);
  let currentTheme = theme === 'dark' ? 'dark' : 'light';
  const modeCompartment = new Compartment();
  const instantCompartment = new Compartment();
  const editingCompartment = new Compartment();
  const autoPairCompartment = new Compartment();

  const headingShortcuts = [0, 1, 2, 3, 4, 5, 6].map((level) => ({
    key: `Mod-${level}`,
    run: (view) => (view.state.readOnly ? false : setHeadingLevel(view, level))
  }));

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
        run: (view) =>
          view.state.readOnly ? false : wrapSelection(view, '**', '粗体')
      },
      {
        key: 'Mod-i',
        run: (view) =>
          view.state.readOnly ? false : wrapSelection(view, '*', '斜体')
      },
      {
        key: 'Mod-k',
        run: (view) => (view.state.readOnly ? false : insertLink(view))
      },
      {
        key: 'Mod-Shift-Backquote',
        run: (view) =>
          view.state.readOnly ? false : wrapSelection(view, '`', '代码')
      },
      {
        key: 'Alt-Shift-5',
        run: (view) =>
          view.state.readOnly ? false : wrapSelection(view, '~~', '删除线')
      },
      {
        key: 'Mod-Shift-q',
        run: (view) => (view.state.readOnly ? false : toggleBlockquote(view))
      },
      {
        key: 'Mod-Shift-k',
        run: (view) => (view.state.readOnly ? false : insertCodeBlock(view))
      },
      {
        key: 'Mod-Shift-x',
        run: (view) => (view.state.readOnly ? false : toggleTaskAtCursor(view))
      },
      {
        key: 'Mod-Shift-]',
        run: (view) => (view.state.readOnly ? false : toggleList(view, false))
      },
      {
        key: 'Mod-Shift-[',
        run: (view) => (view.state.readOnly ? false : toggleList(view, true))
      },
      {
        key: 'Mod-t',
        run: (view) => (view.state.readOnly ? false : insertTable(view))
      },
      {
        key: 'Mod-l',
        run: (view) => selectCurrentLine(view)
      },
      {
        key: 'Mod-Enter',
        run: (view) => (view.state.readOnly ? false : insertLineBelow(view))
      },
      {
        key: 'Mod-\\',
        run: (view) =>
          view.state.readOnly ? false : clearInlineFormatting(view)
      },
      {
        key: 'Tab',
        run: (view) => handleTabIndent(view, false)
      },
      {
        key: 'Shift-Tab',
        run: (view) => handleTabIndent(view, true)
      },
      ...headingShortcuts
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
        EditorView.inputHandler.of(handleSelectionWrapInput),
        autoPairCompartment.of(createAutoPairExtension(autoPairEnabled)),
        syntaxHighlighting(editorHighlightStyle, { fallback: true }),
        markdown({ codeLanguages: languages }),
        EditorState.phrases.of(SEARCH_PHRASES),
        search({ top: true }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        saveKeymap,
        updateListener,
        editorTheme,
        instantPreviewTheme,
        instantCompartment.of(
          createInstantPreview({
            getMode: () => mode,
            getTheme: () => currentTheme,
            resolveImageSource,
            renderMermaid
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
              getTheme: () => currentTheme,
              resolveImageSource,
              renderMermaid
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
    setAutoPair: (nextEnabled) => {
      const next = Boolean(nextEnabled);
      if (autoPairEnabled === next) return;
      autoPairEnabled = next;
      view.dispatch({
        effects: autoPairCompartment.reconfigure(createAutoPairExtension(next))
      });
    },
    setTheme: (nextTheme) => {
      const next = nextTheme === 'dark' ? 'dark' : 'light';
      if (currentTheme === next) return;
      currentTheme = next;
      view.dispatch({
        effects: instantCompartment.reconfigure(
          createInstantPreview({
            getMode: () => mode,
            getTheme: () => currentTheme,
            resolveImageSource,
            renderMermaid
          })
        )
      });
    },
    destroy: () => view.destroy()
  };
}
