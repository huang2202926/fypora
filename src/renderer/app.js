import { openSearchPanel } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import {
  insertLink,
  jumpToLine,
  toggleTaskAtCursor,
  wrapSelection
} from './commands.js';
import { attemptDocumentOpen } from './document-open.js';
import {
  isFileTooLargeError,
  isStaleFileError,
  stripErrorMarker
} from '../shared/errors.js';
import { createEditor } from './editor.js';
import { shouldEnableInstantPreview } from './instant-preview.js';
import { extractHeadings, resolveHeadingAtLine } from './outline.js';
import { renderMarkdown } from './preview.js';
import { createRecoveryCoordinator } from './recovery-coordinator.js';
import brandMarkUrl from './assets/fucktypora-mark.png';
import {
  addWarning,
  countCharacters,
  countWords,
  createInitialState,
  getDocumentLabel,
  loadDocument,
  markDocumentSaved,
  patchState,
  removeWarning,
  shouldPromptExternalOverwrite,
  updateContent
} from './state.js';
import {
  createPlainTextElement,
  renderRecentList
} from './ui-render.js';

const root = document.querySelector('#app');

const icon = (name) => {
  const icons = {
    panel:
      '<path d="M4 5.5h16v13H4zM9 5.5v13M14.5 9h3M14.5 12h3M14.5 15h2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    folder:
      '<path d="M3.5 6.5h6l2 2h9v10h-17z"/><path d="M3.5 10h17"/>',
    save: '<path d="M5 4h12l2 2v14H5zM8 4v6h8V4M8 20v-6h8v6"/>',
    download: '<path d="M12 4v11m-4-4 4 4 4-4M5 19h14"/>',
    sun: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M19.5 15.2A7.8 7.8 0 0 1 8.8 4.5 8.1 8.1 0 1 0 19.5 15.2z"/>',
    focus:
      '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5M8 12h8"/>',
    typewriter:
      '<path d="M5 5h14v3H5zM12 8v10M8 18h8M7 12h3M14 12h3"/>',
    command:
      '<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    file: '<path d="M6 3h8l4 4v14H6zM14 3v5h5"/>'
  };
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
};

const iconButton = (action, iconName, label, extra = '') =>
  `<button class="icon-button" type="button" data-action="${action}" aria-label="${label}" title="${label}" ${extra}>${icon(iconName)}</button>`;

root.innerHTML = `
  <div class="app-frame" id="app-frame" data-theme="light" data-mode="instant" data-sidebar-open="true">
    <header class="app-header" id="app-header">
      <div class="header-leading">
        ${iconButton('toggle-sidebar', 'panel', '显示或隐藏侧栏', 'aria-controls="sidebar" aria-expanded="true"')}
        <div class="brand-mark" aria-hidden="true"><img src="${brandMarkUrl}" alt="" /></div>
        <span class="brand-name" id="app-name">FuckTypora</span>
        <div class="document-heading">
          <span id="document-title">未命名</span>
          <span class="dirty-indicator" id="dirty-indicator" title="有未保存的更改" aria-label="有未保存的更改" hidden>•</span>
        </div>
      </div>
      <div class="header-actions">
        <div class="mode-switcher" role="group" aria-label="视图模式">
          <button type="button" data-mode="instant" aria-pressed="true">即时</button>
          <button type="button" data-mode="source" aria-pressed="false">源码</button>
          <button type="button" data-mode="split" aria-pressed="false">分栏</button>
        </div>
        ${iconButton('toggle-typewriter', 'typewriter', '切换打字机模式', 'aria-pressed="false"')}
        ${iconButton('toggle-theme', 'sun', '切换浅色或深色主题')}
        ${iconButton('toggle-focus', 'focus', '进入专注模式', 'aria-pressed="false"')}
        ${iconButton('open-palette', 'command', '打开命令面板')}
      </div>
    </header>

    <aside class="sidebar" id="sidebar" aria-label="文档导航">
      <div class="sidebar-tabs" role="tablist" aria-label="侧栏面板">
        <button class="sidebar-tab" type="button" role="tab" id="sidebar-tab-files"
          data-sidebar-tab="files" aria-controls="sidebar-panel-files" aria-selected="true">文件</button>
        <button class="sidebar-tab" type="button" role="tab" id="sidebar-tab-outline"
          data-sidebar-tab="outline" aria-controls="sidebar-panel-outline"
          aria-selected="false" tabindex="-1">大纲</button>
      </div>
      <div class="sidebar-panel" id="sidebar-panel-files" role="tabpanel"
        data-sidebar-panel="files" aria-labelledby="sidebar-tab-files">
        <div class="sidebar-primary-actions">
          <button class="wide-button" type="button" data-action="new-document">${icon('plus')}新建文档</button>
          <button class="wide-button secondary" type="button" data-action="open-document">${icon('folder')}打开文件</button>
        </div>
        <section class="sidebar-section recent-section" aria-labelledby="recent-heading">
          <div class="section-heading-row">
            <h2 id="recent-heading">最近文档</h2>
          </div>
          <div class="recent-list" id="recent-list"></div>
        </section>
      </div>
      <div class="sidebar-panel" id="sidebar-panel-outline" role="tabpanel"
        data-sidebar-panel="outline" aria-labelledby="sidebar-tab-outline" hidden>
        <section class="sidebar-section" aria-labelledby="outline-heading">
          <div class="section-heading-row">
            <h2 id="outline-heading">文档大纲</h2>
            <span id="outline-count">0</span>
          </div>
          <nav aria-label="文档标题导航">
            <ol class="outline-list" id="outline-list"></ol>
          </nav>
        </section>
      </div>
    </aside>

    <div
      class="sidebar-divider"
      id="sidebar-divider"
      role="separator"
      aria-label="调整侧栏宽度"
      aria-controls="sidebar"
      aria-orientation="vertical"
      aria-valuemin="180"
      aria-valuemax="640"
      aria-valuenow="248"
      tabindex="0"
    ></div>

    <main class="main-workspace" id="main-workspace">
      <div class="banner-stack" id="banner-stack" aria-live="polite"></div>
      <div class="workspace-grid" id="workspace-grid">
        <section class="editor-pane" id="editor-pane" aria-label="Markdown 编辑区">
          <div class="editor-empty" id="editor-empty" aria-hidden="true">
            <p class="editor-empty-title">开始写作</p>
            <p class="editor-empty-copy">输入 Markdown，或把 .md 文件、图片拖进窗口。</p>
            <div class="editor-empty-shortcuts">
              <span><kbd>Ctrl</kbd><kbd>N</kbd> 新建</span>
              <span><kbd>Ctrl</kbd><kbd>O</kbd> 打开</span>
              <span><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>P</kbd> 命令</span>
            </div>
          </div>
          <div class="editor-host" id="editor-host"></div>
        </section>
        <div
          class="split-divider"
          id="split-divider"
          role="separator"
          aria-label="调整编辑区与预览区宽度"
          aria-orientation="vertical"
          aria-valuemin="30"
          aria-valuemax="70"
          aria-valuenow="52"
          tabindex="0"
          hidden
        ></div>
        <section class="preview-pane" id="preview-pane" aria-label="Markdown 预览" hidden>
          <article class="preview-content" id="preview-content"></article>
        </section>
      </div>
    </main>

    <footer class="status-bar" id="status-bar">
      <span id="status-message" role="status" aria-live="polite">准备写作</span>
      <div class="status-metrics">
        <span id="editing-hint" class="editing-hint" hidden></span>
        <span id="cursor-position">第 1 行，第 1 列</span>
        <span id="character-count">0 字符</span>
        <span id="word-count">0 字词</span>
        <span id="save-state" role="status" aria-live="polite">已保存</span>
      </div>
    </footer>

    <dialog class="decision-dialog" id="decision-dialog" aria-labelledby="decision-title">
      <form method="dialog" class="dialog-card">
        <div class="dialog-icon" aria-hidden="true">${icon('save')}</div>
        <div>
          <h2 id="decision-title">保存更改？</h2>
          <p id="decision-message">当前文档有未保存的更改。</p>
        </div>
        <div class="dialog-actions">
          <button type="button" class="secondary-button" data-decision="cancel" id="decision-cancel">取消</button>
          <button type="button" class="danger-button" data-decision="discard" id="decision-discard">放弃更改</button>
          <button type="button" class="primary-button" data-decision="save" id="decision-save">保存</button>
        </div>
      </form>
    </dialog>

    <dialog class="preferences-dialog" id="preferences-dialog" aria-labelledby="preferences-title">
      <form method="dialog" class="dialog-card preferences-card">
        <div class="dialog-icon" aria-hidden="true">${icon('typewriter')}</div>
        <div class="preferences-fields">
          <h2 id="preferences-title">外观偏好</h2>
          <label class="preference-row">
            <span>正文字号</span>
            <input id="pref-font-size" type="number" min="14" max="24" step="1" />
          </label>
          <label class="preference-row">
            <span>行宽（像素）</span>
            <input id="pref-measure" type="number" min="560" max="1000" step="20" />
          </label>
          <label class="preference-row">
            <span>正文字体</span>
            <select id="pref-font">
              <option value="serif">衬线（Georgia / 宋体）</option>
              <option value="sans">无衬线（Segoe UI / 雅黑）</option>
              <option value="mono">等宽（Cascadia Mono）</option>
            </select>
          </label>
        </div>
        <div class="dialog-actions">
          <button type="button" class="secondary-button" data-pref-action="reset">恢复默认</button>
          <button type="button" class="secondary-button" data-pref-action="cancel">取消</button>
          <button type="submit" class="primary-button" data-pref-action="save">保存</button>
        </div>
      </form>
    </dialog>

    <dialog class="command-dialog" id="command-palette" aria-labelledby="command-title">
      <div class="command-card">
        <div class="command-search-row">
          ${icon('command')}
          <label class="sr-only" for="command-input">搜索命令</label>
          <input id="command-input" type="search" placeholder="输入命令名称…" autocomplete="off" />
          <kbd>Esc</kbd>
        </div>
        <h2 class="sr-only" id="command-title">命令面板</h2>
        <div class="command-list" id="command-list" role="listbox" aria-label="命令列表"></div>
      </div>
    </dialog>

    <div class="drop-overlay" id="drop-overlay" aria-hidden="true">
      <div>${icon('download')}<span>松开以打开文档，或把图片插入当前文档</span></div>
    </div>
  </div>
`;

const elements = {
  frame: document.querySelector('#app-frame'),
  sidebar: document.querySelector('#sidebar'),
  sidebarDivider: document.querySelector('#sidebar-divider'),
  sidebarTabList: document.querySelector('.sidebar-tabs'),
  sidebarTabs: [...document.querySelectorAll('.sidebar-tab[data-sidebar-tab]')],
  sidebarPanels: [...document.querySelectorAll('.sidebar-panel[data-sidebar-panel]')],
  title: document.querySelector('#document-title'),
  dirty: document.querySelector('#dirty-indicator'),
  modeButtons: [...document.querySelectorAll('.mode-switcher button[data-mode]')],
  outline: document.querySelector('#outline-list'),
  outlineCount: document.querySelector('#outline-count'),
  recent: document.querySelector('#recent-list'),
  bannerStack: document.querySelector('#banner-stack'),
  editorHost: document.querySelector('#editor-host'),
  editorEmpty: document.querySelector('#editor-empty'),
  editorPane: document.querySelector('#editor-pane'),
  workspaceGrid: document.querySelector('#workspace-grid'),
  splitDivider: document.querySelector('#split-divider'),
  previewPane: document.querySelector('#preview-pane'),
  preview: document.querySelector('#preview-content'),
  statusMessage: document.querySelector('#status-message'),
  editingHint: document.querySelector('#editing-hint'),
  cursor: document.querySelector('#cursor-position'),
  characterCount: document.querySelector('#character-count'),
  wordCount: document.querySelector('#word-count'),
  saveState: document.querySelector('#save-state'),
  decisionDialog: document.querySelector('#decision-dialog'),
  decisionTitle: document.querySelector('#decision-title'),
  decisionMessage: document.querySelector('#decision-message'),
  decisionSave: document.querySelector('#decision-save'),
  decisionDiscard: document.querySelector('#decision-discard'),
  decisionCancel: document.querySelector('#decision-cancel'),
  preferences: document.querySelector('#preferences-dialog'),
  prefFontSize: document.querySelector('#pref-font-size'),
  prefMeasure: document.querySelector('#pref-measure'),
  prefFont: document.querySelector('#pref-font'),
  palette: document.querySelector('#command-palette'),
  commandInput: document.querySelector('#command-input'),
  commandList: document.querySelector('#command-list'),
  dropOverlay: document.querySelector('#drop-overlay')
};

const desktop = window.fucktypora;
let state = createInitialState();
let editor = null;
let applyingEditorValue = false;
let lastDirtySignal = null;
let currentRecoveryId = createRecoveryId();
let recoveryEntries = [];
let recentEntries = [];
let recoveryTimer = null;
let outlineTimer = null;
let previewTimer = null;
let editorScrollFrame = null;
let previewScrollFrame = null;
let programmedEditorScroll = -1;
let programmedPreviewScroll = -1;
const scrollFrameFallbackMs = 24;
let externalTimer = null;
let externalCheckBusy = false;
let statsTimer = null;
let lastCountedContent = null;
const resolveImageCache = new Map();
let externalDiskDocument = null;
let decisionResolver = null;
let decisionInvoker = null;
let responsiveSidebarAutoCollapsed = false;
let focusSidebarSnapshot = null;
let splitRatio = 52;
let sidebarWidth = 248;
let commandSelectionIndex = 0;
const DEFAULT_PREFERENCES = Object.freeze({
  fontSize: 17,
  measure: 760,
  font: 'serif'
});
const FONT_STACKS = Object.freeze({
  serif: 'Georgia, "Noto Serif SC", "Songti SC", "STSong", serif',
  sans: '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  mono: '"Cascadia Mono", Consolas, "SFMono-Regular", monospace'
});
const SIDEBAR_MIN_WIDTH = 180;
const SIDEBAR_MAX_WIDTH = 640;
const narrowLayoutQuery = window.matchMedia('(max-width: 980px)');
const recoveryCoordinator = createRecoveryCoordinator();

function createRecoveryId() {
  if (globalThis.crypto?.randomUUID) {
    return `draft-${globalThis.crypto.randomUUID()}`;
  }
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function normalizePreferences(value) {
  const fontSize = Math.round(Number(value?.fontSize));
  const measure = Math.round(Number(value?.measure));
  return {
    fontSize:
      Number.isFinite(fontSize) && fontSize >= 14 && fontSize <= 24
        ? fontSize
        : DEFAULT_PREFERENCES.fontSize,
    measure:
      Number.isFinite(measure) && measure >= 560 && measure <= 1000
        ? measure
        : DEFAULT_PREFERENCES.measure,
    font: Object.hasOwn(FONT_STACKS, value?.font)
      ? value.font
      : DEFAULT_PREFERENCES.font
  };
}

function applyPreferences(preferences) {
  const safe = normalizePreferences(preferences);
  const style = document.documentElement.style;
  style.setProperty('--fucktypora-editor-font-size', `${safe.fontSize}px`);
  style.setProperty('--fucktypora-editor-measure', `${safe.measure}px`);
  style.setProperty('--font-reading', FONT_STACKS[safe.font]);
  return safe;
}

function readStoredPreferences() {
  try {
    const raw = localStorage.getItem('fucktypora-preferences');
    return normalizePreferences(raw ? JSON.parse(raw) : {});
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

function writeStoredPreferences(preferences) {
  try {
    localStorage.setItem('fucktypora-preferences', JSON.stringify(preferences));
  } catch {
    // Preferences are optional when storage is unavailable.
  }
}

function openPreferences() {
  const preferences = readStoredPreferences();
  elements.prefFontSize.value = String(preferences.fontSize);
  elements.prefMeasure.value = String(preferences.measure);
  elements.prefFont.value = preferences.font;
  if (!elements.preferences.open) elements.preferences.showModal();
  elements.prefFontSize.focus();
  return true;
}

function closePreferences() {
  if (elements.preferences.open) elements.preferences.close();
  editor?.focus();
}

function applyPreferencesFromForm() {
  const preferences = normalizePreferences({
    fontSize: elements.prefFontSize.value,
    measure: elements.prefMeasure.value,
    font: elements.prefFont.value
  });
  applyPreferences(preferences);
  writeStoredPreferences(preferences);
  closePreferences();
  setStatus('外观偏好已保存');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function setStatus(message, persist = false) {
  state = patchState(state, { status: String(message || '') });
  elements.statusMessage.textContent = state.status || '准备写作';
  if (!persist) {
    const current = state.status;
    window.setTimeout(() => {
      if (state.status === current) {
        state = patchState(state, { status: '' });
        elements.statusMessage.textContent = '准备写作';
      }
    }, 2600);
  }
}

function reportError(context, error) {
  console.error(context, error);
  state = addWarning(state, {
    id: `error-${Date.now()}`,
    kind: 'error',
    message: context
  });
  setStatus(context, true);
  renderBanners();
}

function notifyDirtyState(force = false) {
  if (!force && lastDirtySignal === state.dirty) return;
  lastDirtySignal = state.dirty;
  desktop?.system?.setDirty?.(state.dirty);
}

function updateCountsNow() {
  clearTimeout(statsTimer);
  statsTimer = null;
  if (lastCountedContent === state.content) return;
  lastCountedContent = state.content;
  elements.characterCount.textContent = `${countCharacters(state.content)} 字符`;
  elements.wordCount.textContent = `${countWords(state.content)} 字词`;
}

function scheduleCounts() {
  clearTimeout(statsTimer);
  statsTimer = window.setTimeout(updateCountsNow, 180);
}

function refreshDocumentChrome({ immediateCounts = false } = {}) {
  elements.title.textContent = state.title || '未命名';
  elements.dirty.hidden = !state.dirty;
  elements.saveState.textContent = state.dirty ? '未保存' : '已保存';
  document.title = `${getDocumentLabel(state.title, state.dirty)} - FuckTypora`;
  elements.editorEmpty.hidden = Boolean(state.content.trim());
  if (immediateCounts) updateCountsNow();
  else scheduleCounts();
  notifyDirtyState();
}

function refreshModeChrome() {
  elements.frame.dataset.mode = state.viewMode;
  elements.frame.dataset.theme = state.theme;
  elements.frame.dataset.sidebarOpen = String(state.sidebarOpen);
  elements.frame.dataset.focused = String(state.focused);
  elements.frame.dataset.typewriter = String(state.typewriter);
  document.documentElement.style.colorScheme = state.theme === 'dark' ? 'dark' : 'light';

  for (const button of elements.modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === state.viewMode));
  }

  const sidebarToggle = document.querySelector('[data-action="toggle-sidebar"]');
  sidebarToggle?.setAttribute('aria-expanded', String(state.sidebarOpen));
  elements.sidebar.setAttribute('aria-hidden', String(!state.sidebarOpen));
  refreshSidebarTabs();

  const focusButton = document.querySelector('[data-action="toggle-focus"]');
  focusButton?.setAttribute('aria-pressed', String(state.focused));
  focusButton?.setAttribute('aria-label', state.focused ? '退出专注模式' : '进入专注模式');
  focusButton?.setAttribute('title', state.focused ? '退出专注模式' : '进入专注模式');

  const typewriterButton = document.querySelector('[data-action="toggle-typewriter"]');
  typewriterButton?.setAttribute('aria-pressed', String(state.typewriter));

  const themeButton = document.querySelector('[data-action="toggle-theme"]');
  if (themeButton) {
    const label = state.theme === 'dark' ? '切换为浅色主题' : '切换为深色主题';
    themeButton.setAttribute('aria-label', label);
    themeButton.setAttribute('title', label);
    themeButton.innerHTML = icon(state.theme === 'dark' ? 'sun' : 'moon');
  }

  elements.previewPane.hidden = state.viewMode !== 'split';
  elements.editorPane.hidden = false;
  updateEditingChrome();
  syncInstantPreviewNotice();
  elements.sidebarDivider.hidden =
    !state.sidebarOpen || state.focused || narrowLayoutQuery.matches;
  elements.splitDivider.hidden =
    state.viewMode !== 'split' || narrowLayoutQuery.matches;
  applySplitRatio(splitRatio);
}

function syncInstantPreviewNotice() {
  const lines = editor?.view.state.doc.lines ?? 1;
  const length = editor?.view.state.doc.length ?? 0;
  const disabled =
    state.viewMode === 'instant' &&
    !shouldEnableInstantPreview({ lineCount: lines, length, mode: 'instant' });
  const existing = state.warnings.some((warning) => warning.id === 'instant-scale');

  if (disabled && !existing) {
    state = addWarning(state, {
      id: 'instant-scale',
      kind: 'scale',
      message: `文档较大（${lines} 行 / ${length} 字符），即时渲染已暂时关闭，先以源码显示，避免编辑卡顿。`
    });
    renderBanners();
  } else if (!disabled && existing) {
    state = removeWarning(state, 'instant-scale');
    renderBanners();
  }
}

function syncResponsiveSidebar() {
  if (narrowLayoutQuery.matches && state.sidebarOpen) {
    responsiveSidebarAutoCollapsed = true;
    state = patchState(state, { sidebarOpen: false });
    refreshModeChrome();
  } else if (!narrowLayoutQuery.matches && responsiveSidebarAutoCollapsed) {
    responsiveSidebarAutoCollapsed = false;
    state = patchState(state, { sidebarOpen: true });
    refreshModeChrome();
  }
}

function applyEditorDocument(content) {
  applyingEditorValue = true;
  try {
    editor?.setValue(content);
  } finally {
    applyingEditorValue = false;
  }
  updateEditingChrome();
}

function updateEditingChrome() {
  const instant = state.viewMode === 'instant';
  const editing = Boolean(instant && editor?.isEditing());
  elements.frame.dataset.editing = String(editing);
  if (elements.editingHint) {
    elements.editingHint.hidden = !instant;
    elements.editingHint.textContent = editing
      ? '编辑中 · Esc 退出'
      : '双击正文编辑';
  }
}

function exitInstantEditing() {
  if (!editor?.isEditing() || state.viewMode !== 'instant') return false;
  editor.setEditing(false);
  updateEditingChrome();
  setStatus('已退出编辑，双击正文继续编辑');
  return true;
}

function handleEditorDoubleClick(event) {
  if (state.viewMode !== 'instant' || !editor || editor.isEditing()) return;
  if (event.target?.closest?.('input.cm-md-task-checkbox')) return;

  const position = editor.view.posAtCoords({
    x: event.clientX,
    y: event.clientY
  });
  if (!Number.isFinite(position)) return;

  event.preventDefault();
  editor.setEditing(true);
  editor.view.dispatch({
    selection: { anchor: position },
    scrollIntoView: true
  });
  editor.focus();
  updateEditingChrome();
  setStatus('编辑中：按 Esc 退出');
}

function handleGlobalPointerDown(event) {
  if (!editor?.isEditing() || state.viewMode !== 'instant') return;
  if (elements.editorPane.contains(event.target)) return;
  if (
    elements.decisionDialog.open ||
    elements.preferences.open ||
    elements.palette.open
  ) {
    return;
  }
  exitInstantEditing();
}

function afterContentChange() {
  refreshDocumentChrome();
  syncInstantPreviewNotice();
  scheduleOutline();
  scheduleRecovery();
  if (state.viewMode === 'split') schedulePreview();
}

function initializeEditor() {
  editor = createEditor({
    parent: elements.editorHost,
    initialValue: state.content,
    onChange(value) {
      if (applyingEditorValue) return;
      state = updateContent(state, value);
      afterContentChange();
    },
    onSelectionChange(selection, docChanged) {
      const line = editor.view.state.doc.lineAt(selection.head);
      const column = selection.head - line.from + 1;
      elements.cursor.textContent = `第 ${line.number} 行，第 ${column} 列`;
      updateActiveOutline(line.number);
      if (state.typewriter && docChanged) {
        editor.view.dispatch({
          effects: EditorView.scrollIntoView(selection.head, { y: 'center' })
        });
      }
    },
    onSave: () => {
      void saveDocument();
    },
    resolveImageSource: (source) =>
      desktop?.files?.resolveImage
        ? desktop.files.resolveImage(state.path, source)
        : source
  });
  editor.view.contentDOM.setAttribute('aria-label', 'Markdown 编辑器');
  editor.view.contentDOM.setAttribute('aria-multiline', 'true');
  editor.view.scrollDOM.addEventListener('scroll', handleEditorScroll, {
    passive: true
  });
  editor.view.contentDOM.addEventListener('paste', handleEditorPaste);
  editor.view.contentDOM.addEventListener('dblclick', handleEditorDoubleClick);
  document.addEventListener('pointerdown', handleGlobalPointerDown, true);
  updateEditingChrome();
}

const IMAGE_FILE_PATTERN = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/iu;

function imageNameFromFile(file) {
  return String(file?.name || '图片').replace(/\.[^.]+$/u, '') || '图片';
}

function insertMarkdownAtCursor(markdown) {
  const view = editor?.view;
  if (!view) return false;

  const range = view.state.selection.main;
  const doc = view.state.doc;
  const before =
    range.from > 0 ? doc.sliceString(range.from - 1, range.from) : '\n';
  const after =
    range.to < doc.length ? doc.sliceString(range.to, range.to + 1) : '\n';
  const prefix = range.from === 0 || before === '\n' ? '' : '\n\n';
  const suffix = range.to === doc.length || after === '\n' ? '' : '\n\n';
  const insert = `${prefix}${markdown}${suffix}`;

  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + prefix.length + markdown.length },
    scrollIntoView: true
  });
  view.focus();
  return true;
}

function imageMarkdown(alt, markdownPath) {
  const safeAlt = String(alt || '图片').replace(/\]/gu, '\\]');
  return `![${safeAlt}](${markdownPath})`;
}

async function ensureDocumentPathForImage() {
  if (state.path) return true;
  setStatus('插入图片前需要先保存文档', true);
  await saveDocument(true);
  return Boolean(state.path);
}

async function insertClipboardImage() {
  if (!(await ensureDocumentPathForImage())) return false;
  setStatus('正在保存粘贴的图片…', true);
  try {
    const image = await desktop.files.saveClipboardImage(state.path);
    insertMarkdownAtCursor(imageMarkdown('粘贴的图片', image.markdownPath));
    setStatus(`图片已保存到 ${image.markdownPath}`);
    return true;
  } catch (error) {
    reportError('粘贴图片失败', error);
    return false;
  }
}

async function insertDroppedImages(files) {
  if (!(await ensureDocumentPathForImage())) return false;
  setStatus(`正在导入 ${files.length} 张图片…`, true);
  try {
    for (const file of files) {
      const sourcePath = desktop.files.pathForDroppedFile(file);
      if (!sourcePath) continue;
      const image = await desktop.files.importImage(state.path, sourcePath);
      insertMarkdownAtCursor(
        imageMarkdown(imageNameFromFile(file), image.markdownPath)
      );
    }
    setStatus(`已导入 ${files.length} 张图片到 assets/`);
    return true;
  } catch (error) {
    reportError('导入图片失败', error);
    return false;
  }
}

function handleEditorPaste(event) {
  const data = event.clipboardData;
  if (!data) return;
  const items = [...(data.items ?? [])];
  const hasImage = items.some(
    (item) => item.kind === 'file' && item.type.startsWith('image/')
  );
  if (!hasImage) return;
  event.preventDefault();
  void insertClipboardImage();
}

function setViewMode(mode) {
  if (!['instant', 'source', 'split'].includes(mode)) return false;
  state = patchState(state, { viewMode: mode });
  editor?.setMode(mode);
  refreshModeChrome();
  resetScrollSync();
  if (mode === 'split') {
    renderPreviewNow();
    const nearTop = editor ? editor.view.scrollDOM.scrollTop <= 64 : true;
    if (editor && nearTop) {
      editor.view.scrollDOM.scrollTop = 0;
      elements.previewPane.scrollTop = 0;
    } else {
      syncPreviewFromEditor();
    }
  }
  if (mode !== 'instant') editor?.focus();
  return true;
}

function applyTheme(theme) {
  const nextTheme = theme === 'dark' ? 'dark' : 'light';
  state = patchState(state, { theme: nextTheme });
  try {
    localStorage.setItem('fucktypora-theme', nextTheme);
  } catch {
    // Theme persistence is optional when storage is unavailable.
  }
  refreshModeChrome();
  desktop?.system?.setWindowTheme?.(nextTheme);
}

function toggleTheme() {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  return true;
}

function toggleFocus() {
  if (!state.focused) {
    focusSidebarSnapshot = state.sidebarOpen;
    state = patchState(state, { focused: true, sidebarOpen: false });
  } else {
    const restoreSidebar = focusSidebarSnapshot ?? state.sidebarOpen;
    focusSidebarSnapshot = null;
    state = patchState(state, {
      focused: false,
      sidebarOpen: !narrowLayoutQuery.matches && restoreSidebar
    });
  }
  refreshModeChrome();
  editor?.focus();
  return true;
}

function toggleTypewriter() {
  state = patchState(state, { typewriter: !state.typewriter });
  refreshModeChrome();
  editor?.focus();
  return true;
}

function toggleSidebar() {
  state = patchState(state, { sidebarOpen: !state.sidebarOpen });
  refreshModeChrome();
  return true;
}

function refreshSidebarTabs() {
  for (const tab of elements.sidebarTabs) {
    const selected = tab.dataset.sidebarTab === state.sidebarTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const panel of elements.sidebarPanels) {
    panel.hidden = panel.dataset.sidebarPanel !== state.sidebarTab;
  }
}

// The outline is only visible in its own tab, so reveal the current section
// when the tab is opened instead of leaving the list scrolled to the top.
function revealActiveOutlineItem() {
  const active = elements.outline.querySelector('.outline-item.is-active');
  if (active && typeof active.scrollIntoView === 'function') {
    active.scrollIntoView({ block: 'nearest' });
  }
}

function setSidebarTab(tab) {
  const next = tab === 'outline' ? 'outline' : 'files';
  if (state.sidebarTab === next) {
    return false;
  }
  state = patchState(state, { sidebarTab: next });
  refreshSidebarTabs();
  try {
    localStorage.setItem('fucktypora-sidebar-tab', next);
  } catch {
    // Tab persistence is optional when storage is unavailable.
  }
  if (next === 'outline') {
    revealActiveOutlineItem();
  }
  return true;
}

function sidebarWidthBounds() {
  const frameWidth =
    elements.frame.getBoundingClientRect().width ||
    window.innerWidth ||
    1280;
  return {
    min: SIDEBAR_MIN_WIDTH,
    max: Math.max(
      SIDEBAR_MIN_WIDTH,
      Math.min(SIDEBAR_MAX_WIDTH, Math.floor(frameWidth - 360))
    )
  };
}

function applySidebarWidth(value) {
  const bounds = sidebarWidthBounds();
  sidebarWidth = Math.min(
    bounds.max,
    Math.max(bounds.min, Math.round(Number(value) || 248))
  );
  elements.frame.style.setProperty('--sidebar-width', `${sidebarWidth}px`);
  elements.sidebarDivider.setAttribute('aria-valuemin', String(bounds.min));
  elements.sidebarDivider.setAttribute('aria-valuemax', String(bounds.max));
  elements.sidebarDivider.setAttribute('aria-valuenow', String(sidebarWidth));
}

function setSidebarWidth(value, persist = true) {
  applySidebarWidth(value);
  if (persist) {
    try {
      localStorage.setItem('fucktypora-sidebar-width', String(sidebarWidth));
    } catch {
      // Sidebar width persistence is optional.
    }
  }
}

function bindSidebarDivider() {
  let dragging = false;

  const updateFromPointer = (event) => {
    const bounds = elements.frame.getBoundingClientRect();
    if (!bounds.width) return;
    setSidebarWidth(event.clientX - bounds.left, false);
  };

  const finishDrag = (event) => {
    if (!dragging) return;
    dragging = false;
    elements.frame.classList.remove('is-resizing-sidebar');
    document.body.classList.remove('is-resizing-sidebar');
    elements.sidebarDivider.releasePointerCapture?.(event.pointerId);
    setSidebarWidth(sidebarWidth);
  };

  elements.sidebarDivider.addEventListener('pointerdown', (event) => {
    if (elements.sidebarDivider.hidden) return;
    event.preventDefault();
    dragging = true;
    elements.frame.classList.add('is-resizing-sidebar');
    document.body.classList.add('is-resizing-sidebar');
    elements.sidebarDivider.setPointerCapture?.(event.pointerId);
    updateFromPointer(event);
  });
  elements.sidebarDivider.addEventListener('pointermove', (event) => {
    if (dragging) updateFromPointer(event);
  });
  elements.sidebarDivider.addEventListener('pointerup', finishDrag);
  elements.sidebarDivider.addEventListener('pointercancel', finishDrag);
  elements.sidebarDivider.addEventListener('keydown', (event) => {
    const { min, max } = sidebarWidthBounds();
    const step = event.shiftKey ? 24 : 8;
    const changes = {
      ArrowLeft: sidebarWidth - step,
      ArrowRight: sidebarWidth + step,
      Home: min,
      End: max
    };
    if (!(event.key in changes)) return;
    event.preventDefault();
    setSidebarWidth(changes[event.key]);
  });
}

function applySplitRatio(value) {
  splitRatio = Math.min(70, Math.max(30, Number(value) || 52));
  elements.workspaceGrid.style.setProperty('--split-ratio', `${splitRatio}%`);
  elements.splitDivider.setAttribute('aria-valuenow', String(Math.round(splitRatio)));
}

function setSplitRatio(value, persist = true) {
  applySplitRatio(value);
  if (persist) {
    try {
      localStorage.setItem('fucktypora-split-ratio', String(splitRatio));
    } catch {
      // Window layout persistence is optional.
    }
  }
}

function bindSplitDivider() {
  let dragging = false;

  const updateFromPointer = (event) => {
    const bounds = elements.workspaceGrid.getBoundingClientRect();
    if (!bounds.width) return;
    setSplitRatio(((event.clientX - bounds.left) / bounds.width) * 100, false);
  };

  elements.splitDivider.addEventListener('pointerdown', (event) => {
    if (elements.splitDivider.hidden) return;
    dragging = true;
    elements.splitDivider.setPointerCapture?.(event.pointerId);
    updateFromPointer(event);
  });
  elements.splitDivider.addEventListener('pointermove', (event) => {
    if (dragging) updateFromPointer(event);
  });
  elements.splitDivider.addEventListener('pointerup', (event) => {
    if (!dragging) return;
    dragging = false;
    elements.splitDivider.releasePointerCapture?.(event.pointerId);
    setSplitRatio(splitRatio);
  });
  elements.splitDivider.addEventListener('keydown', (event) => {
    const changes = {
      ArrowLeft: splitRatio - 2,
      ArrowRight: splitRatio + 2,
      Home: 30,
      End: 70
    };
    if (!(event.key in changes)) return;
    event.preventDefault();
    setSplitRatio(changes[event.key]);
  });
}

function renderOutline() {
  elements.outline.replaceChildren();
  elements.outlineCount.textContent = String(state.headings.length);

  if (!state.headings.length) {
    const empty = document.createElement('li');
    empty.className = 'outline-empty';
    empty.textContent = '在文档中添加标题后，大纲会显示在这里。';
    elements.outline.append(empty);
    return;
  }

  for (const heading of state.headings) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `outline-item outline-level-${heading.level}`;
    button.dataset.line = String(heading.line);
    button.textContent = heading.text;
    button.title = heading.text;
    item.append(button);
    elements.outline.append(item);
  }
}

function updateActiveOutline(line) {
  const active = resolveHeadingAtLine(state.headings, line);
  for (const button of elements.outline.querySelectorAll('[data-line]')) {
    button.classList.toggle('is-active', Number(button.dataset.line) === active?.line);
  }
}

function refreshOutlineNow() {
  state = patchState(state, { headings: extractHeadings(state.content) });
  renderOutline();
  const selection = editor?.view.state.selection.main;
  if (selection) {
    const line = editor.view.state.doc.lineAt(selection.head);
    updateActiveOutline(line.number);
  }
}

function scheduleOutline() {
  clearTimeout(outlineTimer);
  outlineTimer = window.setTimeout(refreshOutlineNow, 120);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

// rAF stalls completely while the window is hidden, minimized or fully
// occluded, so scroll sync races it against a short timer: whoever fires
// first runs the callback, exactly once, and the handle stays cancellable.
function requestScrollFrame(callback) {
  let settled = false;
  let frameId = null;
  let timerId = null;

  const clearSources = () => {
    if (frameId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(frameId);
    }
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
    frameId = null;
    timerId = null;
  };

  const run = () => {
    if (settled) return;
    settled = true;
    clearSources();
    callback();
  };

  if (typeof window.requestAnimationFrame === 'function') {
    frameId = window.requestAnimationFrame(run);
  }
  timerId = window.setTimeout(run, scrollFrameFallbackMs);

  return {
    cancel() {
      settled = true;
      clearSources();
    }
  };
}

function assignEditorScrollTop(value) {
  const scroller = editor.view.scrollDOM;
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const next = clamp(Math.max(0, value), 0, max);
  // Skip when the scroller already sits here: no scroll event follows, so an
  // echo marker would stay armed and swallow the next real user scroll.
  if (Math.abs(scroller.scrollTop - next) < 0.6) return;
  programmedEditorScroll = next;
  scroller.scrollTop = next;
}

function assignPreviewScrollTop(value) {
  const pane = elements.previewPane;
  const max = Math.max(0, pane.scrollHeight - pane.clientHeight);
  const next = clamp(Math.max(0, value), 0, max);
  if (Math.abs(pane.scrollTop - next) < 0.6) return;
  programmedPreviewScroll = next;
  pane.scrollTop = next;
}

// Pending frames and echo guards describe a layout that is about to be torn
// down, so a mode change drops them instead of letting a late callback act on
// stale scroll positions.
function resetScrollSync() {
  editorScrollFrame?.cancel();
  previewScrollFrame?.cancel();
  editorScrollFrame = null;
  previewScrollFrame = null;
  programmedEditorScroll = -1;
  programmedPreviewScroll = -1;
}

function editorPaddingTop() {
  if (!editor) return 0;
  return (
    Number.parseFloat(
      window.getComputedStyle(editor.view.scrollDOM).paddingTop
    ) || 0
  );
}

function topLineInEditor() {
  if (!editor) return null;
  const view = editor.view;
  const padding = editorPaddingTop();
  const height = Math.max(
    0,
    view.scrollDOM.scrollTop - padding
  );
  const block = view.lineBlockAtHeight(height);
  const line = view.state.doc.lineAt(block.from);
  return {
    line: line.number,
    fraction:
      block.height > 0
        ? clamp((height - block.top) / block.height, 0, 1)
        : 0
  };
}

function previewBlocks() {
  return [...elements.preview.children].filter(
    (node) => node.nodeType === 1 && node.dataset.line
  );
}

// A rendered block owns the source lines from its own start up to the next
// block's start, which lets one long paragraph scroll-sync line by line.
function blockSpan(blocks, index, lastLine) {
  const start = Number(blocks[index].dataset.line);
  const end =
    index + 1 < blocks.length
      ? Number(blocks[index + 1].dataset.line)
      : lastLine + 1;
  return { start, span: Math.max(1, end - start) };
}

function lastBlockBefore(blocks, line) {
  let low = 0;
  let high = blocks.length - 1;
  let found = 0;

  while (low <= high) {
    const middle = (low + high) >> 1;
    if (Number(blocks[middle].dataset.line) <= line) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

function firstBlockInViewport(blocks, paneTop) {
  let low = 0;
  let high = blocks.length - 1;
  let found = blocks.length - 1;

  while (low <= high) {
    const middle = (low + high) >> 1;
    if (blocks[middle].getBoundingClientRect().bottom > paneTop + 0.5) {
      found = middle;
      high = middle - 1;
    } else {
      low = middle + 1;
    }
  }
  return found;
}

function topBlockInPreview() {
  const blocks = previewBlocks();
  if (!blocks.length || !editor) return null;

  const pane = elements.previewPane;
  const paneTop = pane.getBoundingClientRect().top;
  const index = firstBlockInViewport(blocks, paneTop);
  const block = blocks[index];
  const rect = block.getBoundingClientRect();
  const lastLine = editor.view.state.doc.lines;
  const { start, span } = blockSpan(blocks, index, lastLine);
  const ratio = rect.height > 0 ? clamp((paneTop - rect.top) / rect.height, 0, 1) : 0;
  const position = start + ratio * span;

  return {
    line: Math.min(Math.floor(position), lastLine),
    fraction: position - Math.floor(position)
  };
}

function syncPreviewFromEditor() {
  if (state.viewMode !== 'split' || !editor) return;

  const pane = elements.previewPane;
  const blocks = previewBlocks();
  if (!blocks.length) return;

  const editorScroller = editor.view.scrollDOM;
  const editorMax = editorScroller.scrollHeight - editorScroller.clientHeight;
  const previewMax = pane.scrollHeight - pane.clientHeight;

  if (editorMax > 0 && editorScroller.scrollTop >= editorMax - 1) {
    assignPreviewScrollTop(previewMax);
    return;
  }
  if (editorScroller.scrollTop <= editorPaddingTop() + 1) {
    assignPreviewScrollTop(0);
    return;
  }

  const position = topLineInEditor();
  if (!position) return;

  const index = lastBlockBefore(blocks, position.line);
  const { start, span } = blockSpan(blocks, index, editor.view.state.doc.lines);
  const block = blocks[index];
  const rect = block.getBoundingClientRect();
  const paneRect = pane.getBoundingClientRect();
  const within = clamp(position.line - start + position.fraction, 0, span);

  assignPreviewScrollTop(
    pane.scrollTop +
      (rect.top - paneRect.top) +
      rect.height * (within / span)
  );
}

function syncEditorFromPreview() {
  if (state.viewMode !== 'split' || !editor) return;

  const pane = elements.previewPane;
  const blocks = previewBlocks();
  if (!blocks.length) return;

  const previewMax = pane.scrollHeight - pane.clientHeight;
  if (previewMax > 0 && pane.scrollTop >= previewMax - 1) {
    const scroller = editor.view.scrollDOM;
    assignEditorScrollTop(scroller.scrollHeight - scroller.clientHeight);
    return;
  }

  const contentPaddingTop =
    Number.parseFloat(window.getComputedStyle(elements.preview).paddingTop) || 0;
  if (pane.scrollTop <= contentPaddingTop + 1) {
    assignEditorScrollTop(0);
    return;
  }

  const position = topBlockInPreview();
  if (!position) return;

  const view = editor.view;
  const line = view.state.doc.line(clamp(position.line, 1, view.state.doc.lines));
  const block = view.lineBlockAt(line.from);
  assignEditorScrollTop(
    editorPaddingTop() + block.top + block.height * position.fraction
  );
}

function handleEditorScroll() {
  if (state.viewMode !== 'split' || !editor) return;
  const scrollTop = editor.view.scrollDOM.scrollTop;
  const echo = Math.abs(scrollTop - programmedEditorScroll) < 0.6;
  // The guard means "the position we last wrote". It is consumed by the first
  // event that matches it, so a frame delayed by a hidden window can never
  // swallow the next real user scroll.
  programmedEditorScroll = -1;
  if (echo) return;
  if (editorScrollFrame !== null) return;
  editorScrollFrame = requestScrollFrame(() => {
    editorScrollFrame = null;
    syncPreviewFromEditor();
  });
}

function handlePreviewScroll() {
  if (state.viewMode !== 'split' || !editor) return;
  const scrollTop = elements.previewPane.scrollTop;
  const echo = Math.abs(scrollTop - programmedPreviewScroll) < 0.6;
  programmedPreviewScroll = -1;
  if (echo) return;
  if (previewScrollFrame !== null) return;
  previewScrollFrame = requestScrollFrame(() => {
    previewScrollFrame = null;
    syncEditorFromPreview();
  });
}

async function hydratePreviewImages() {
  if (!elements.preview || !desktop?.files?.resolveImage) return;
  const images = [...elements.preview.querySelectorAll('img[src]')];

  await Promise.all(
    images.map(async (image) => {
      if (image.hasAttribute('data-remote-src')) return;
      const source = image.getAttribute('src');
      if (!source) return;
      try {
        const key = `${state.path}\u0000${source}`;
        let resolved = resolveImageCache.get(key);
        if (resolved === undefined) {
          resolved = await desktop.files.resolveImage(state.path, source);
          if (resolveImageCache.size > 200) resolveImageCache.clear();
          resolveImageCache.set(key, resolved || '');
        }
        if (resolved) {
          image.src = resolved;
        } else if (!/^(?:https?:|data:)/i.test(source)) {
          image.alt = `${image.alt || '图片'}（无法载入）`;
          image.classList.add('is-broken');
        }
      } catch {
        image.classList.add('is-broken');
      }
    })
  );
}

function renderPreviewNow() {
  const html = renderMarkdown(state.content, {
    lineAnchors: true,
    blockRemoteImages: true
  });

  if (state.content.trim() && !html.trim()) {
    elements.preview.innerHTML =
      '<p class="preview-empty">预览生成失败，请切换到源码模式检查内容。</p>';
    reportError('预览生成失败，请检查文档内容', new Error('Empty sanitized output'));
    return;
  }

  elements.preview.innerHTML =
    html || '<p class="preview-empty">开始写作后，预览会显示在这里。</p>';
  void hydratePreviewImages();
  if (state.viewMode === 'split') syncPreviewFromEditor();
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = window.setTimeout(renderPreviewNow, 160);
}

function renderRecentDocuments() {
  renderRecentList(elements.recent, recentEntries, {
    fileIconMarkup: icon('file'),
    removeIconMarkup: icon('close')
  });
}

async function loadRecentDocuments() {
  try {
    recentEntries = await desktop.files.recent();
    renderRecentDocuments();
  } catch (error) {
    reportError('最近文档读取失败', error);
  }
}

function removeRecoveryWarning() {
  state = removeWarning(state, 'recovery');
  renderBanners();
}

function showRecoveryWarning() {
  if (!recoveryEntries.length) {
    removeRecoveryWarning();
    return;
  }

  const label = recoveryEntries.length > 1 ? `（共 ${recoveryEntries.length} 个）` : '';
  state = addWarning(state, {
    id: 'recovery',
    kind: 'recovery',
    message: `发现上次未正常保存的草稿${label}。`
  });
  renderBanners();
}

function renderBanners() {
  elements.bannerStack.replaceChildren();

  for (const warning of state.warnings) {
    const banner = document.createElement('div');
    banner.className = `banner banner-${warning.kind}`;
    banner.dataset.warningId = warning.id;

    banner.append(createPlainTextElement('span', warning.message));

    const actions = document.createElement('div');
    actions.className = 'banner-actions';

    if (warning.kind === 'recovery') {
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'small-button primary';
      restore.dataset.action = 'restore-recovery';
      restore.textContent = '恢复草稿';

      const discard = document.createElement('button');
      discard.type = 'button';
      discard.className = 'small-button secondary';
      discard.dataset.action = 'discard-recovery';
      discard.textContent = '丢弃';

      if (recoveryEntries.length > 1) {
        const select = document.createElement('select');
        select.className = 'recovery-select';
        select.id = 'recovery-select';
        select.setAttribute('aria-label', '选择要处理的恢复草稿');
        recoveryEntries.forEach((entry, index) => {
          const option = document.createElement('option');
          option.value = String(index);
          const stamp = new Date(entry.updatedAt).toLocaleString('zh-CN', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          });
          option.textContent = `${entry.title || '未命名'} · ${stamp}`;
          select.append(option);
        });
        actions.append(select);
      }

      actions.append(restore, discard);
    } else if (warning.kind === 'scale') {
      // Informational only: clears automatically when the document shrinks or
      // the view mode changes.
    } else if (warning.kind === 'external') {
      const reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'small-button primary';
      reload.dataset.action = 'reload-external';
      reload.textContent = '重新载入';

      const keep = document.createElement('button');
      keep.type = 'button';
      keep.className = 'small-button secondary';
      keep.dataset.action = 'keep-external';
      keep.textContent = '保留当前版本';
      actions.append(reload, keep);
    } else {
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'small-button secondary';
      dismiss.dataset.action = 'dismiss-warning';
      dismiss.dataset.warningId = warning.id;
      dismiss.textContent = '关闭';
      actions.append(dismiss);
    }

    banner.append(actions);
    elements.bannerStack.append(banner);
  }
}

function askDecision({
  title,
  message,
  saveLabel = '保存',
  discardLabel = '放弃更改',
  cancelLabel = '取消',
  showDiscard = true
}) {
  if (decisionResolver) {
    const previous = decisionResolver;
    decisionResolver = null;
    previous('cancel');
    if (elements.decisionDialog.open) {
      elements.decisionDialog.close();
    }
  }

  elements.decisionTitle.textContent = title;
  elements.decisionMessage.textContent = message;
  elements.decisionSave.textContent = saveLabel;
  elements.decisionDiscard.textContent = discardLabel;
  elements.decisionCancel.textContent = cancelLabel;
  elements.decisionDiscard.hidden = !showDiscard;
  decisionInvoker = document.activeElement;

  return new Promise((resolve) => {
    decisionResolver = resolve;
    if (!elements.decisionDialog.open) {
      elements.decisionDialog.showModal();
    }
    elements.decisionSave.focus();
  });
}

function finishDecision(decision) {
  if (!decisionResolver) return;
  const resolve = decisionResolver;
  decisionResolver = null;
  if (elements.decisionDialog.open) elements.decisionDialog.close();
  resolve(decision);
  if (decisionInvoker instanceof HTMLElement) decisionInvoker.focus();
  decisionInvoker = null;
}

async function clearRecoveryById(recoveryId, failureMessage) {
  if (!recoveryId) return true;
  try {
    await recoveryCoordinator.clear(recoveryId, (id) =>
      desktop.recovery.clear(id)
    );
    return true;
  } catch (error) {
    if (failureMessage) reportError(failureMessage, error);
    return false;
  }
}

async function clearCurrentRecovery(failureMessage = '恢复草稿清理失败') {
  return clearRecoveryById(currentRecoveryId, failureMessage);
}

async function prepareDocumentTransition() {
  if (!state.dirty) return { allowed: true, recoveryIdToClear: null };

  const decision = await askDecision({
    title: '保存当前更改？',
    message: '打开其他文档前，请先处理当前文档中的未保存内容。'
  });

  if (decision === 'cancel') return { allowed: false, recoveryIdToClear: null };
  if (decision === 'save') {
    return {
      allowed: await saveDocument(),
      recoveryIdToClear: null
    };
  }
  if (decision === 'discard') {
    return {
      allowed: true,
      recoveryIdToClear: currentRecoveryId
    };
  }
  return { allowed: false, recoveryIdToClear: null };
}

async function loadDocumentIntoEditor(document) {
  state = loadDocument(state, document);
  currentRecoveryId = createRecoveryId();
  externalDiskDocument = null;
  recoveryTimer && clearTimeout(recoveryTimer);
  applyEditorDocument(state.content);
  resolveImageCache.clear();
  refreshDocumentChrome({ immediateCounts: true });
  syncInstantPreviewNotice();
  refreshOutlineNow();
  renderPreviewNow();
  setStatus(`已打开 ${state.title}`);
  await loadRecentDocuments();
  editor?.focus();
}

async function loadOpenedDocument(document) {
  let resolvedDocument = document;
  if (document?.needsEncodingConversion) {
    const decision = await askDecision({
      title: '需要转换文件编码',
      message: `${document.name || '该文件'}不是 UTF-8 文本。可以转换为 UTF-8 后打开；确认前不会修改原文件。`,
      saveLabel: '转换并打开',
      cancelLabel: '取消',
      showDiscard: false
    });
    if (decision !== 'save') return false;
    resolvedDocument = await desktop.files.convertToUtf8(document.path);
  }

  await loadDocumentIntoEditor(resolvedDocument);
  return true;
}

async function openDocumentFromDialog() {
  const transition = await prepareDocumentTransition();
  if (!transition.allowed) return false;
  const result = await attemptDocumentOpen({
    currentState: state,
    recoveryId: currentRecoveryId,
    openDocument: () => desktop.files.open(),
    onLoaded: loadOpenedDocument,
    onError: (error) => {
      reportError(
        isFileTooLargeError(error)
          ? stripErrorMarker(error)
          : '打开文件失败，请确认文件为 UTF-8 编码',
        error
      );
    }
  });
  if (!result.opened) return false;
  await clearRecoveryById(transition.recoveryIdToClear, '旧文档恢复草稿清理失败');
  return true;
}

async function openDocumentAtPath(filePath) {
  if (!filePath) return false;
  const transition = await prepareDocumentTransition();
  if (!transition.allowed) return false;
  const result = await attemptDocumentOpen({
    currentState: state,
    recoveryId: currentRecoveryId,
    openDocument: () => desktop.files.openPath(filePath),
    onLoaded: loadOpenedDocument,
    onError: (error) => {
      reportError(
        isFileTooLargeError(error)
          ? stripErrorMarker(error)
          : '打开文件失败，请确认文件存在且为 UTF-8 编码',
        error
      );
    }
  });
  if (!result.opened) return false;
  await clearRecoveryById(transition.recoveryIdToClear, '旧文档恢复草稿清理失败');
  return true;
}

function writeCurrentDocument({ saveAs = false, expectedMtimeMs = null, force = false } = {}) {
  const payload = {
    content: state.content,
    bom: state.bom,
    defaultPath: state.path || `${state.title || '未命名'}.md`
  };

  if (saveAs || !state.path) {
    return desktop.files.saveAs(payload);
  }

  return desktop.files.save({
    path: state.path,
    content: state.content,
    bom: state.bom,
    expectedMtimeMs,
    force
  });
}

async function saveDocument(saveAs = false) {
  const currentContent = editor?.getValue() ?? state.content;
  state = updateContent(state, currentContent);
  refreshDocumentChrome();

  const confirmedExternalOverwrite = shouldPromptExternalOverwrite(
    state,
    saveAs
  );
  if (confirmedExternalOverwrite) {
    const decision = await askDecision({
      title: '文件已被外部修改',
      message: '保存会覆盖磁盘上的新版本。是否继续覆盖？',
      saveLabel: '覆盖保存',
      cancelLabel: '取消',
      showDiscard: false
    });
    if (decision !== 'save') return false;
  }

  try {
    let saved;
    try {
      saved = await writeCurrentDocument({
        saveAs,
        expectedMtimeMs: saveAs ? null : state.mtimeMs,
        force: confirmedExternalOverwrite
      });
    } catch (error) {
      if (!isStaleFileError(error) || saveAs) throw error;

      const decision = await askDecision({
        title: '磁盘上的文件已改变',
        message:
          '这个文件在打开后被其他程序修改过。现在保存会覆盖磁盘上的版本；取消则保留当前内存内容，稍后再次保存时仍会询问。',
        saveLabel: '覆盖保存',
        cancelLabel: '取消这次保存',
        showDiscard: false
      });
      if (decision !== 'save') {
        setStatus('保存已取消，内存中的内容仍然保留', true);
        return false;
      }

      externalDiskDocument = null;
      saved = await writeCurrentDocument({
        saveAs: false,
        expectedMtimeMs: null,
        force: true
      });
    }

    if (!saved) return false;
    const latestContent = editor?.getValue() ?? state.content;
    const previousRecoveryId = currentRecoveryId;
    state = markDocumentSaved(state, saved, latestContent);
    currentRecoveryId = createRecoveryId();
    externalDiskDocument = null;
    resolveImageCache.clear();
    refreshDocumentChrome({ immediateCounts: true });
    await loadRecentDocuments();
    await clearRecoveryById(previousRecoveryId, '文件已保存，但恢复草稿清理失败');
    if (state.dirty) {
      scheduleRecovery();
      setStatus('已保存到磁盘，仍有未保存更改');
    } else {
      setStatus(`已保存 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`);
    }
    return !state.dirty;
  } catch (error) {
    reportError('保存失败，请检查文件权限', error);
    return false;
  }
}

async function newDocument() {
  const transition = await prepareDocumentTransition();
  if (!transition.allowed) return false;
  state = loadDocument(state, {
    path: '',
    name: '未命名',
    content: '',
    bom: false,
    mtimeMs: null
  });
  currentRecoveryId = createRecoveryId();
  externalDiskDocument = null;
  applyEditorDocument('');
  refreshDocumentChrome();
  refreshOutlineNow();
  renderPreviewNow();
  await clearRecoveryById(transition.recoveryIdToClear, '旧文档恢复草稿清理失败');
  setStatus('已新建文档');
  editor?.focus();
  return true;
}

async function exportHtml() {
  const body = renderMarkdown(editor?.getValue() ?? state.content);
  if (state.content.trim() && !body.trim()) {
    reportError('导出失败：文档没有可安全导出的内容', new Error('Empty sanitized output'));
    return false;
  }

  const title = state.title.replace(/\.(?:md|markdown|txt)$/i, '') || '未命名';
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark}body{max-width:760px;margin:56px auto;padding:0 28px;font:18px/1.75 Georgia,"Noto Serif SC",serif;color:#29241f;background:#fdfcf9}h1,h2,h3,h4{line-height:1.3}pre{overflow:auto;padding:18px;border:1px solid #d8cfc2;border-radius:9px;background:#f1eadf;font:13px/1.7 Consolas,monospace}code{font-family:Consolas,monospace}pre code{background:transparent}.hljs-keyword,.hljs-selector-tag,.hljs-literal{color:#8c4f82}.hljs-string,.hljs-attr{color:#4f745b}.hljs-number,.hljs-symbol{color:#a35f25}.hljs-title,.hljs-function{color:#386c87}.hljs-comment,.hljs-quote{color:#8a7e6e;font-style:italic}blockquote{margin-left:0;padding-left:18px;border-left:3px solid #b9772d;color:#5e554c}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d8cfc2;padding:8px 12px;text-align:left}th{background:#f1eadf}img{max-width:100%;height:auto}.task-list-item{list-style:none}.task-list-item input{margin:0 .5em 0 -1.3em;accent-color:#b45309}
</style>
</head>
<body>
${body}
</body>
</html>`;

  try {
    const result = await desktop.files.exportHtml({
      html,
      defaultPath: `${title}.html`
    });
    if (result) setStatus(`已导出 ${result}`);
    return Boolean(result);
  } catch (error) {
    reportError('导出 HTML 失败', error);
    return false;
  }
}

function scheduleRecovery() {
  clearTimeout(recoveryTimer);
  if (!state.dirty) return;

  recoveryTimer = window.setTimeout(async () => {
    if (!state.dirty) return;
    const recoveryId = currentRecoveryId;
    try {
      const write = desktop.recovery.write({
        id: recoveryId,
        title: state.title,
        path: state.path,
        content: state.content,
        updatedAt: Date.now()
      });
      recoveryCoordinator.track(recoveryId, write);
      await write;
    } catch (error) {
      reportError('自动恢复草稿写入失败', error);
    }
  }, 800);
}

async function initializeRecovery() {
  try {
    recoveryEntries = await desktop.recovery.list();
    showRecoveryWarning();
  } catch (error) {
    reportError('恢复草稿读取失败', error);
  }
}

function selectedRecoveryEntry() {
  const select = document.querySelector('#recovery-select');
  const index = Number(select?.value);
  return recoveryEntries[Number.isInteger(index) ? index : 0] ?? null;
}

async function restoreNextRecovery() {
  const entry = selectedRecoveryEntry();
  if (!entry) return false;
  const transition = await prepareDocumentTransition();
  if (!transition.allowed) return false;

  try {
    let diskDocument = null;
    if (entry.path) {
      try {
        diskDocument = await desktop.files.peek(entry.path);
      } catch {
        diskDocument = null;
      }
    }

    if (diskDocument) {
      state = loadDocument(state, diskDocument);
      state = updateContent(state, entry.content);
      state = patchState(state, { title: entry.title || state.title });
    } else {
      state = loadDocument(state, {
        path: entry.path || '',
        name: entry.title || '恢复的草稿',
        content: '',
        bom: false,
        mtimeMs: null
      });
      state = updateContent(state, entry.content);
    }

    currentRecoveryId = entry.id;
    applyEditorDocument(state.content);
    refreshDocumentChrome();
    refreshOutlineNow();
    renderPreviewNow();
    if (transition.recoveryIdToClear !== entry.id) {
      await clearRecoveryById(transition.recoveryIdToClear, '旧文档恢复草稿清理失败');
    }
    recoveryEntries = recoveryEntries.filter((item) => item.id !== entry.id);
    showRecoveryWarning();
    setStatus('已恢复未保存草稿');
    return true;
  } catch (error) {
    reportError('恢复草稿失败', error);
    return false;
  }
}

async function discardNextRecovery() {
  const entry = selectedRecoveryEntry();
  if (!entry) return false;
  try {
    await desktop.recovery.clear(entry.id);
    recoveryEntries = recoveryEntries.filter((item) => item.id !== entry.id);
    showRecoveryWarning();
    setStatus('已丢弃恢复草稿');
    return true;
  } catch (error) {
    reportError('丢弃恢复草稿失败', error);
    return false;
  }
}

async function checkExternalChanges() {
  if (!state.path || externalCheckBusy || !desktop?.files?.peek) return;
  externalCheckBusy = true;

  try {
    const info = await desktop.files.info(state.path);
    if (!info) return;
    if (state.mtimeMs !== null && Number(info.mtimeMs) === Number(state.mtimeMs)) {
      return;
    }

    const diskDocument = await desktop.files.peek(state.path);
    if (!diskDocument) return;
    externalDiskDocument = diskDocument;

    if (diskDocument.content !== state.content) {
      state = patchState(state, { externalConflict: true });
      state = addWarning(state, {
        id: 'external',
        kind: 'external',
        message: '文件已在其他程序中修改。'
      });
      renderBanners();
    } else {
      state = patchState(state, { mtimeMs: Number(info.mtimeMs) });
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn('External change check failed', error);
    }
  } finally {
    externalCheckBusy = false;
  }
}

async function reloadExternalDocument() {
  try {
    const diskDocument =
      externalDiskDocument || (await desktop.files.peek(state.path));
    if (!diskDocument) return false;
    state = loadDocument(state, diskDocument);
    applyEditorDocument(state.content);
    refreshDocumentChrome();
    refreshOutlineNow();
    renderPreviewNow();
    externalDiskDocument = null;
    setStatus('已重新载入磁盘版本');
    return true;
  } catch (error) {
    reportError('重新载入文件失败', error);
    return false;
  }
}

function keepCurrentExternalVersion() {
  state = patchState(state, {
    externalConflict: false,
    externalAcknowledged: true,
    mtimeMs: externalDiskDocument?.mtimeMs ?? state.mtimeMs,
    warnings: state.warnings.filter((warning) => warning.kind !== 'external')
  });
  externalDiskDocument = null;
  renderBanners();
  setStatus('已保留当前编辑内容；保存时会再次确认覆盖');
  return true;
}

const commandDefinitions = [
  { id: 'new-document', group: '文件', label: '新建文档', hint: 'Ctrl+N', run: newDocument },
  { id: 'open-document', group: '文件', label: '打开 Markdown 文档', hint: 'Ctrl+O', run: openDocumentFromDialog },
  { id: 'save-document', group: '文件', label: '保存', hint: 'Ctrl+S', run: saveDocument },
  { id: 'save-as', group: '文件', label: '另存为', hint: 'Ctrl+Shift+S', run: () => saveDocument(true) },
  { id: 'export-html', group: '文件', label: '导出为 HTML', hint: 'Ctrl+Shift+E', run: exportHtml },
  { id: 'instant-mode', group: '视图', label: '切换到即时模式', hint: 'Ctrl+Shift+1', run: () => setViewMode('instant') },
  { id: 'source-mode', group: '视图', label: '切换到源码模式', hint: 'Ctrl+Shift+2', run: () => setViewMode('source') },
  { id: 'split-mode', group: '视图', label: '切换到分栏模式', hint: 'Ctrl+Shift+3', run: () => setViewMode('split') },
  { id: 'light-theme', group: '视图', label: '使用浅色主题', hint: '', run: () => applyTheme('light') || true },
  { id: 'dark-theme', group: '视图', label: '使用深色主题', hint: '', run: () => applyTheme('dark') || true },
  { id: 'toggle-theme', group: '视图', label: '切换浅色 / 深色主题', hint: 'Ctrl+Shift+T', run: toggleTheme },
  { id: 'toggle-focus', group: '视图', label: '专注模式', hint: 'F11', run: toggleFocus },
  { id: 'toggle-typewriter', group: '视图', label: '打字机模式', hint: '', run: toggleTypewriter },
  { id: 'preferences', group: '视图', label: '外观偏好设置…', hint: 'Ctrl+,', run: openPreferences },
  { id: 'bold', group: '编辑', label: '加粗', hint: 'Ctrl+B', run: () => wrapSelection(editor?.view, '**', '粗体') },
  { id: 'italic', group: '编辑', label: '斜体', hint: 'Ctrl+I', run: () => wrapSelection(editor?.view, '*', '斜体') },
  { id: 'link', group: '编辑', label: '插入链接', hint: 'Ctrl+K', run: () => insertLink(editor?.view) },
  { id: 'task', group: '编辑', label: '切换任务列表', hint: '', run: () => toggleTaskAtCursor(editor?.view) },
  { id: 'find', group: '编辑', label: '在当前文档中查找', hint: 'Ctrl+F', run: () => editor && openSearchPanel(editor.view) },
  { id: 'show-about', group: '帮助', label: '关于 FuckTypora', hint: '', run: showAbout }
];

function showAbout() {
  void desktop?.system?.about?.();
  return true;
}

const commandById = new Map(commandDefinitions.map((command) => [command.id, command]));

async function runCommand(commandId) {
  const command = commandById.get(commandId);
  if (!command) return false;
  const result = await command.run();
  return result !== false;
}

function commandButtons() {
  return [...elements.commandList.querySelectorAll('[data-command-id]')];
}

function selectCommand(index) {
  const buttons = commandButtons();
  if (!buttons.length) {
    commandSelectionIndex = -1;
    return;
  }
  const next = Math.min(Math.max(index, 0), buttons.length - 1);
  commandSelectionIndex = next;
  buttons.forEach((button, buttonIndex) => {
    const selected = buttonIndex === next;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
    if (selected) button.scrollIntoView?.({ block: 'nearest' });
  });
}

function renderCommandList(query = '') {
  const normalized = query.trim().toLowerCase();
  const commands = commandDefinitions.filter((command) =>
    `${command.group} ${command.label} ${command.id} ${command.hint}`
      .toLowerCase()
      .includes(normalized)
  );
  elements.commandList.replaceChildren();

  let currentGroup = '';
  for (const command of commands) {
    if (command.group !== currentGroup) {
      currentGroup = command.group;
      const heading = document.createElement('div');
      heading.className = 'command-group-label';
      heading.textContent = currentGroup;
      elements.commandList.append(heading);
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'command-item';
    button.dataset.commandId = command.id;
    button.setAttribute('role', 'option');
    button.innerHTML = `<span>${escapeHtml(command.label)}</span>${
      command.hint ? `<kbd>${escapeHtml(command.hint)}</kbd>` : ''
    }`;
    elements.commandList.append(button);
  }

  if (!commands.length) {
    const empty = document.createElement('p');
    empty.className = 'command-empty';
    empty.textContent = '没有匹配的命令';
    elements.commandList.append(empty);
    commandSelectionIndex = -1;
    return;
  }

  selectCommand(0);
}

function openCommandPalette() {
  elements.commandInput.value = '';
  renderCommandList();
  if (!elements.palette.open) {
    elements.palette.showModal();
  }
  elements.commandInput.focus();
  return true;
}

function closeCommandPalette() {
  if (elements.palette.open) elements.palette.close();
  editor?.focus();
}

function handleKeyboard(event) {
  if (event.defaultPrevented) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const shift = event.shiftKey;
  let commandId = null;

  if (event.key === 'F11') commandId = 'toggle-focus';
  else if (
    event.key === 'Escape' &&
    state.viewMode === 'instant' &&
    editor?.isEditing()
  ) {
    event.preventDefault();
    exitInstantEditing();
    return;
  } else if (event.key === 'Escape' && state.focused) {
    event.preventDefault();
    toggleFocus();
    return;
  } else if (ctrl && shift && event.code === 'KeyS') commandId = 'save-as';
  else if (ctrl && shift && event.code === 'KeyP') commandId = 'open-palette';
  else if (ctrl && shift && event.code === 'KeyT') commandId = 'toggle-theme';
  else if (ctrl && shift && event.code === 'Digit1') commandId = 'instant-mode';
  else if (ctrl && shift && event.code === 'Digit2') commandId = 'source-mode';
  else if (ctrl && shift && event.code === 'Digit3') commandId = 'split-mode';
  else if (ctrl && event.code === 'KeyN') commandId = 'new-document';
  else if (ctrl && event.code === 'KeyO') commandId = 'open-document';
  else if (ctrl && event.code === 'KeyS') commandId = 'save-document';
  else if (ctrl && event.code === 'KeyB') commandId = 'bold';
  else if (ctrl && event.code === 'KeyI') commandId = 'italic';
  else if (ctrl && event.code === 'KeyK') commandId = 'link';
  else if (ctrl && event.code === 'KeyF') commandId = 'find';
  else if (ctrl && (event.code === 'Comma' || event.key === ',')) {
    commandId = 'preferences';
  }

  if (commandId === 'open-palette') {
    event.preventDefault();
    openCommandPalette();
    return;
  }

  if (commandId) {
    event.preventDefault();
    void runCommand(commandId);
  }
}

function bindEvents() {
  bindSidebarDivider();
  bindSplitDivider();
  elements.sidebarTabList?.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    event.preventDefault();
    const next = state.sidebarTab === 'files' ? 'outline' : 'files';
    setSidebarTab(next);
    document.getElementById(`sidebar-tab-${next}`)?.focus();
  });

  elements.previewPane.addEventListener('scroll', handlePreviewScroll, {
    passive: true
  });
  elements.preview.addEventListener('click', async (event) => {
    const remoteImage = event.target.closest('img[data-remote-src]');
    if (remoteImage) {
      event.preventDefault();
      const source = remoteImage.dataset.remoteSrc;
      if (!source || !desktop?.system?.fetchImage) return;
      remoteImage.classList.add('is-loading');
      setStatus('正在加载远程图片…', true);
      try {
        const dataUrl = await desktop.system.fetchImage(source);
        remoteImage.src = dataUrl;
        remoteImage.removeAttribute('data-remote-src');
        remoteImage.classList.remove('is-loading', 'remote-image-placeholder');
        setStatus('远程图片已加载');
      } catch (error) {
        remoteImage.classList.remove('is-loading');
        reportError('远程图片加载失败', error);
      }
      return;
    }

    const checkbox = event.target.closest('input.task-list-checkbox[data-task-line]');
    if (checkbox && !checkbox.disabled && editor) {
      event.preventDefault();
      const number = Number(checkbox.dataset.taskLine);
      if (!Number.isInteger(number) || number < 1 || number > editor.view.state.doc.lines) {
        return;
      }
      const line = editor.view.state.doc.line(number);
      const match = /\[([ xX])\]/u.exec(line.text);
      if (!match) return;
      const from = line.from + match.index + 1;
      editor.view.dispatch({
        changes: {
          from,
          to: from + 1,
          insert: match[1].toLowerCase() === 'x' ? ' ' : 'x'
        }
      });
      editor.view.focus();
      return;
    }

    const anchor = event.target.closest('a[href]');
    if (!anchor) return;
    event.preventDefault();

    const rawHref = anchor.getAttribute('href') || '';
    if (rawHref.startsWith('#')) {
      let id = rawHref.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // Keep the raw fragment when it is not valid percent-encoding.
      }
      const target =
        [...elements.preview.querySelectorAll('[id]')].find(
          (element) => element.id === id
        ) || document.getElementById(id);
      target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    try {
      await desktop.system.openExternal(anchor.href);
    } catch (error) {
      reportError('无法打开外部链接', error);
    }
  });

  root.addEventListener('click', async (event) => {
    const prefAction = event.target.closest('[data-pref-action]');
    if (prefAction) {
      const action = prefAction.dataset.prefAction;
      if (action === 'cancel') closePreferences();
      else if (action === 'save') return;
      else if (action === 'reset') {
        elements.prefFontSize.value = String(DEFAULT_PREFERENCES.fontSize);
        elements.prefMeasure.value = String(DEFAULT_PREFERENCES.measure);
        elements.prefFont.value = DEFAULT_PREFERENCES.font;
      }
      return;
    }

    const decision = event.target.closest('[data-decision]');
    if (decision) {
      finishDecision(decision.dataset.decision);
      return;
    }

    const commandButton = event.target.closest('[data-command-id]');
    if (commandButton) {
      const commandId = commandButton.dataset.commandId;
      closeCommandPalette();
      void runCommand(commandId);
      return;
    }

    const recentOpen = event.target.closest('[data-recent-index]');
    if (recentOpen) {
      const entry = recentEntries[Number(recentOpen.dataset.recentIndex)];
      if (entry) void openDocumentAtPath(entry.path);
      return;
    }

    const recentRemove = event.target.closest('[data-remove-recent]');
    if (recentRemove) {
      event.stopPropagation();
      const entry = recentEntries[Number(recentRemove.dataset.removeRecent)];
      if (entry) {
        try {
          await desktop.files.removeRecent(entry.path);
          await loadRecentDocuments();
          setStatus('已从最近文档移除');
        } catch (error) {
          reportError('移除最近文档失败', error);
        }
      }
      return;
    }

    const outlineButton = event.target.closest('[data-line]');
    if (outlineButton && editor) {
      const line = Number(outlineButton.dataset.line);
      jumpToLine(editor.view, line);
      updateActiveOutline(line);
      if (state.viewMode === 'split') {
        requestScrollFrame(() => {
          requestScrollFrame(syncPreviewFromEditor);
        });
      }
      return;
    }

    const modeButton = event.target.closest('.mode-switcher button[data-mode]');
    if (modeButton) {
      setViewMode(modeButton.dataset.mode);
      return;
    }

    const sidebarTabButton = event.target.closest('[data-sidebar-tab]');
    if (sidebarTabButton) {
      setSidebarTab(sidebarTabButton.dataset.sidebarTab);
      return;
    }

    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;

    switch (actionButton.dataset.action) {
      case 'toggle-sidebar':
        toggleSidebar();
        break;
      case 'toggle-theme':
        toggleTheme();
        break;
      case 'toggle-focus':
        toggleFocus();
        break;
      case 'toggle-typewriter':
        toggleTypewriter();
        break;
      case 'open-palette':
        openCommandPalette();
        break;
      case 'new-document':
        void newDocument();
        break;
      case 'open-document':
        void openDocumentFromDialog();
        break;
      case 'restore-recovery':
        void restoreNextRecovery();
        break;
      case 'discard-recovery':
        void discardNextRecovery();
        break;
      case 'reload-external':
        void reloadExternalDocument();
        break;
      case 'keep-external':
        keepCurrentExternalVersion();
        break;
      case 'dismiss-warning': {
        const warningId = actionButton.dataset.warningId;
        if (warningId) {
          state = removeWarning(state, warningId);
          renderBanners();
        }
        break;
      }
      default:
        break;
    }
  });

  elements.palette.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeCommandPalette();
  });
  elements.commandInput.addEventListener('input', () => {
    renderCommandList(elements.commandInput.value);
  });
  elements.commandInput.addEventListener('keydown', (event) => {
    const buttons = commandButtons();
    if (!buttons.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      selectCommand(commandSelectionIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      selectCommand(commandSelectionIndex - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectCommand(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectCommand(buttons.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      (buttons[commandSelectionIndex] ?? buttons[0]).click();
    }
  });
  elements.commandList.addEventListener('pointermove', (event) => {
    const button = event.target.closest('[data-command-id]');
    if (!button) return;
    const buttons = commandButtons();
    const index = buttons.indexOf(button);
    if (index >= 0 && index !== commandSelectionIndex) selectCommand(index);
  });

  elements.decisionDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishDecision('cancel');
  });
  elements.preferences.addEventListener('cancel', (event) => {
    event.preventDefault();
    closePreferences();
  });
  elements.preferences.addEventListener('submit', (event) => {
    event.preventDefault();
    applyPreferencesFromForm();
  });
  window.addEventListener('keydown', handleKeyboard);

  window.addEventListener('dragenter', (event) => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    elements.dropOverlay.classList.add('is-visible');
  });
  window.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
  });
  window.addEventListener('dragleave', (event) => {
    if (event.clientX <= 0 || event.clientY <= 0) {
      elements.dropOverlay.classList.remove('is-visible');
    }
  });
  window.addEventListener('drop', async (event) => {
    event.preventDefault();
    elements.dropOverlay.classList.remove('is-visible');
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length || !desktop?.files?.pathForDroppedFile) return;

    const imageFiles = files.filter(
      (file) =>
        file.type?.startsWith('image/') ||
        IMAGE_FILE_PATTERN.test(file.name || '')
    );
    if (imageFiles.length) {
      await insertDroppedImages(imageFiles);
      return;
    }

    const filePath = desktop.files.pathForDroppedFile(files[0]);
    if (filePath) await openDocumentAtPath(filePath);
  });

  desktop?.events?.onOpenPath?.((filePath) => {
    void openDocumentAtPath(filePath);
  });
  desktop?.events?.onMenuCommand?.((command) => {
    void runCommand(command);
  });
  desktop?.events?.onCloseRequest?.(async () => {
    if (!state.dirty) {
      desktop.system.resolveClose(true);
      return;
    }

    const decision = await askDecision({
      title: '退出前保存？',
      message: '当前文档有未保存的更改。'
    });
    if (decision === 'cancel') {
      desktop.system.resolveClose(false);
      return;
    }
    if (decision === 'save' && !(await saveDocument())) {
      desktop.system.resolveClose(false);
      return;
    }
    if (decision === 'discard') {
      await clearCurrentRecovery();
    }
    desktop.system.resolveClose(true);
  });
}

async function initialize() {
  let savedTheme = 'light';
  try {
    savedTheme = localStorage.getItem('fucktypora-theme') === 'dark' ? 'dark' : 'light';
  } catch {
    savedTheme = 'light';
  }
  state = patchState(state, { theme: savedTheme });
  desktop?.system?.setWindowTheme?.(savedTheme);
  try {
    splitRatio = Number(localStorage.getItem('fucktypora-split-ratio')) || 52;
  } catch {
    splitRatio = 52;
  }
  applySplitRatio(splitRatio);
  try {
    sidebarWidth = Number(localStorage.getItem('fucktypora-sidebar-width')) || 248;
  } catch {
    sidebarWidth = 248;
  }
  applySidebarWidth(sidebarWidth);
  try {
    const savedTab = localStorage.getItem('fucktypora-sidebar-tab');
    if (savedTab === 'outline' || savedTab === 'files') {
      state = patchState(state, { sidebarTab: savedTab });
    }
  } catch {
    // Storage failures keep the default files tab.
  }

  applyPreferences(readStoredPreferences());
  syncResponsiveSidebar();
  narrowLayoutQuery.addEventListener('change', syncResponsiveSidebar);
  initializeEditor();
  bindEvents();
  refreshDocumentChrome();
  refreshModeChrome();
  refreshOutlineNow();
  renderPreviewNow();
  renderBanners();

  await Promise.all([loadRecentDocuments(), initializeRecovery()]);
  notifyDirtyState(true);
  const pendingOpenPath = await desktop.system.takePendingOpen();
  if (pendingOpenPath) {
    await openDocumentAtPath(pendingOpenPath);
  }
  externalTimer = window.setInterval(() => {
    void checkExternalChanges();
  }, 3000);
  editor?.focus();
}

void initialize();
