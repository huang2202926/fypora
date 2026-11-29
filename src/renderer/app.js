import { openSearchPanel } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import {
  insertLink,
  jumpToLine,
  toggleTaskAtCursor,
  wrapSelection
} from './commands.js';
import { attemptDocumentOpen } from './document-open.js';
import { createEditor } from './editor.js';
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
      '<path d="M8 3H4v4M16 3h4v4M8 21H4v-4M16 21h4v-4"/><circle cx="12" cy="12" r="4"/>',
    typewriter: '<path d="M5 18h14M7 15l2-8h6l2 8M9 11h6M12 7V4"/>',
    command:
      '<path d="M9 7V5a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v2M9 17v2a2 2 0 1 1-2-2h10a2 2 0 1 1-2 2v-2M6 8h12v8H6z"/>',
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

    <dialog class="command-dialog" id="command-palette" aria-labelledby="command-title">
      <div class="command-card">
        <div class="command-search-row">
          ${icon('command')}
          <label class="sr-only" for="command-input">搜索命令</label>
          <input id="command-input" type="search" placeholder="输入命令名称…" autocomplete="off" />
          <kbd>Esc</kbd>
        </div>
        <h2 class="sr-only" id="command-title">命令面板</h2>
        <div class="command-list" id="command-list"></div>
      </div>
    </dialog>

    <div class="drop-overlay" id="drop-overlay" aria-hidden="true">
      <div>${icon('download')}<span>松开以打开 Markdown 文档</span></div>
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
  editorPane: document.querySelector('#editor-pane'),
  workspaceGrid: document.querySelector('#workspace-grid'),
  splitDivider: document.querySelector('#split-divider'),
  previewPane: document.querySelector('#preview-pane'),
  preview: document.querySelector('#preview-content'),
  statusMessage: document.querySelector('#status-message'),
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
let externalDiskDocument = null;
let decisionResolver = null;
let decisionInvoker = null;
let responsiveSidebarAutoCollapsed = false;
let focusSidebarSnapshot = null;
let splitRatio = 52;
let sidebarWidth = 248;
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

function refreshDocumentChrome() {
  elements.title.textContent = state.title || '未命名';
  elements.dirty.hidden = !state.dirty;
  elements.saveState.textContent = state.dirty ? '未保存' : '已保存';
  document.title = `${getDocumentLabel(state.title, state.dirty)} - FuckTypora`;
  elements.characterCount.textContent = `${countCharacters(state.content)} 字符`;
  elements.wordCount.textContent = `${countWords(state.content)} 字词`;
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
  elements.sidebarDivider.hidden =
    !state.sidebarOpen || state.focused || narrowLayoutQuery.matches;
  elements.splitDivider.hidden =
    state.viewMode !== 'split' || narrowLayoutQuery.matches;
  applySplitRatio(splitRatio);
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
}

function afterContentChange() {
  refreshDocumentChrome();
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
    onSelectionChange(selection) {
      const line = editor.view.state.doc.lineAt(selection.head);
      const column = selection.head - line.from + 1;
      elements.cursor.textContent = `第 ${line.number} 行，第 ${column} 列`;
      updateActiveOutline(line.number);
      if (state.typewriter) {
        editor.view.dispatch({
          effects: EditorView.scrollIntoView(selection.head, { y: 'center' })
        });
      }
    },
    onSave: () => {
      void saveDocument();
    }
  });
  editor.view.contentDOM.setAttribute('aria-label', 'Markdown 编辑器');
  editor.view.contentDOM.setAttribute('aria-multiline', 'true');
  editor.view.scrollDOM.addEventListener('scroll', handleEditorScroll, {
    passive: true
  });
}

function setViewMode(mode) {
  if (!['instant', 'source', 'split'].includes(mode)) return false;
  state = patchState(state, { viewMode: mode });
  editor?.setMode(mode);
  refreshModeChrome();
  resetScrollSync();
  if (mode === 'split') {
    renderPreviewNow();
    syncPreviewFromEditor();
  }
  editor?.focus();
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
      const source = image.getAttribute('src');
      if (!source) return;
      try {
        const resolved = await desktop.files.resolveImage(state.path, source);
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
  const html = renderMarkdown(state.content, { lineAnchors: true });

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
      actions.append(restore, discard);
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
  refreshDocumentChrome();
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
      reportError('打开文件失败，请确认文件为 UTF-8 编码', error);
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
      reportError('打开文件失败，请确认文件存在且为 UTF-8 编码', error);
    }
  });
  if (!result.opened) return false;
  await clearRecoveryById(transition.recoveryIdToClear, '旧文档恢复草稿清理失败');
  return true;
}

async function saveDocument(saveAs = false) {
  const currentContent = editor?.getValue() ?? state.content;
  state = updateContent(state, currentContent);
  refreshDocumentChrome();

  if (shouldPromptExternalOverwrite(state, saveAs)) {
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
    const payload = {
      content: state.content,
      bom: state.bom,
      defaultPath: state.path || `${state.title || '未命名'}.md`
    };
    const saved =
      saveAs || !state.path
        ? await desktop.files.saveAs(payload)
        : await desktop.files.save({ path: state.path, content: state.content, bom: state.bom });

    if (!saved) return false;
    const latestContent = editor?.getValue() ?? state.content;
    const previousRecoveryId = currentRecoveryId;
    state = markDocumentSaved(state, saved, latestContent);
    currentRecoveryId = createRecoveryId();
    externalDiskDocument = null;
    refreshDocumentChrome();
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
:root{color-scheme:light dark}body{max-width:760px;margin:56px auto;padding:0 28px;font:18px/1.75 Georgia,"Noto Serif SC",serif;color:#29241f;background:#fbf8f1}h1,h2,h3,h4{line-height:1.3}pre{overflow:auto;padding:18px;border-radius:8px;background:#f0eae0}code{font-family:Consolas,monospace}blockquote{margin-left:0;padding-left:18px;border-left:3px solid #b9772d;color:#5e554c}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d8cfc2;padding:8px 12px;text-align:left}img{max-width:100%;height:auto}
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

async function restoreNextRecovery() {
  const entry = recoveryEntries[0];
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
  const entry = recoveryEntries[0];
  if (!entry) return false;
  try {
    await desktop.recovery.clear(entry.id);
    recoveryEntries = recoveryEntries.slice(1);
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
  { id: 'new-document', label: '新建文档', hint: 'Ctrl+N', run: newDocument },
  { id: 'open-document', label: '打开 Markdown 文档', hint: 'Ctrl+O', run: openDocumentFromDialog },
  { id: 'save-document', label: '保存', hint: 'Ctrl+S', run: saveDocument },
  { id: 'save-as', label: '另存为', hint: 'Ctrl+Shift+S', run: () => saveDocument(true) },
  { id: 'export-html', label: '导出为 HTML', hint: '命令面板', run: exportHtml },
  { id: 'instant-mode', label: '切换到即时模式', hint: 'Ctrl+Shift+1', run: () => setViewMode('instant') },
  { id: 'source-mode', label: '切换到源码模式', hint: 'Ctrl+Shift+2', run: () => setViewMode('source') },
  { id: 'split-mode', label: '切换到分栏模式', hint: 'Ctrl+Shift+3', run: () => setViewMode('split') },
  { id: 'light-theme', label: '使用浅色主题', hint: '命令面板', run: () => applyTheme('light') || true },
  { id: 'dark-theme', label: '使用深色主题', hint: '命令面板', run: () => applyTheme('dark') || true },
  { id: 'toggle-theme', label: '切换浅色 / 深色主题', hint: 'Ctrl+Shift+T', run: toggleTheme },
  { id: 'toggle-focus', label: '专注模式', hint: 'F11', run: toggleFocus },
  { id: 'toggle-typewriter', label: '打字机模式', hint: '命令面板', run: toggleTypewriter },
  { id: 'bold', label: '加粗', hint: 'Ctrl+B', run: () => wrapSelection(editor?.view, '**', '粗体') },
  { id: 'italic', label: '斜体', hint: 'Ctrl+I', run: () => wrapSelection(editor?.view, '*', '斜体') },
  { id: 'link', label: '插入链接', hint: 'Ctrl+K', run: () => insertLink(editor?.view) },
  { id: 'task', label: '切换任务列表', hint: '命令面板', run: () => toggleTaskAtCursor(editor?.view) },
  { id: 'find', label: '在当前文档中查找', hint: 'Ctrl+F', run: () => editor && openSearchPanel(editor.view) },
  { id: 'show-about', label: '关于 FuckTypora', hint: '命令面板', run: showAbout }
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

function renderCommandList(query = '') {
  const normalized = query.trim().toLowerCase();
  const commands = commandDefinitions.filter((command) =>
    `${command.label} ${command.id} ${command.hint}`.toLowerCase().includes(normalized)
  );
  elements.commandList.replaceChildren();

  for (const command of commands) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'command-item';
    button.dataset.commandId = command.id;
    button.innerHTML = `<span>${escapeHtml(command.label)}</span><kbd>${escapeHtml(command.hint)}</kbd>`;
    elements.commandList.append(button);
  }

  if (!commands.length) {
    const empty = document.createElement('p');
    empty.className = 'command-empty';
    empty.textContent = '没有匹配的命令';
    elements.commandList.append(empty);
  }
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
  else if (event.key === 'Escape' && state.focused) {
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
    const anchor = event.target.closest('a[href]');
    if (!anchor) return;
    event.preventDefault();
    try {
      await desktop.system.openExternal(anchor.href);
    } catch (error) {
      reportError('无法打开外部链接', error);
    }
  });

  root.addEventListener('click', async (event) => {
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
    if (event.key === 'Enter') {
      event.preventDefault();
      elements.commandList.querySelector('[data-command-id]')?.click();
    }
  });

  elements.decisionDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishDecision('cancel');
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
    const file = event.dataTransfer?.files?.[0];
    if (!file || !desktop?.files?.pathForDroppedFile) return;
    const filePath = desktop.files.pathForDroppedFile(file);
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
