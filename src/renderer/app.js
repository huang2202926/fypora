import { redo, undo } from '@codemirror/commands';
import { openSearchPanel } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import {
  clearInlineFormatting,
  insertCodeBlock,
  insertLineBelow,
  insertLink,
  insertTable,
  jumpToLine,
  selectCurrentLine,
  setHeadingLevel,
  toggleBlockquote,
  toggleList,
  toggleTaskAtCursor,
  wrapSelection
} from './commands.js';
import { attemptDocumentOpen } from './document-open.js';
import {
  formatOpenError,
  formatSaveError,
  isStaleFileError
} from '../shared/errors.js';
import { createEditor } from './editor.js';
import { buildExportHtml } from './export-html.js';
import { fuzzyScore } from './fuzzy-match.js';
import { shouldEnableInstantPreview } from './instant-preview.js';
import { hydrateMermaidInHtml, renderMermaidSvg } from './mermaid-renderer.js';
import { extractHeadings, resolveHeadingAtLine } from './outline.js';
import { renderMarkdown, slugifyHeading } from './preview.js';
import { createRecoveryCoordinator } from './recovery-coordinator.js';
import {
  createTab,
  findTabByPath,
  getNextActiveTabId,
  hasDirtyTabs,
  isDisposableUntitledTab
} from './tab-store.js';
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
  getCompactDirectory,
  getParentDirectory,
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
    file: '<path d="M6 3h8l4 4v14H6zM14 3v5h5"/>',
    code: '<path d="m9 8-4 4 4 4M15 8l4 4-4 4"/>',
    folderOpen: '<path d="M3.5 7.5h6l2 2h9v8.5h-17z"/><path d="M6 12.5h12"/>',
    sliders:
      '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="11" cy="18" r="2"/>',
    chevronRight: '<path d="m9 6 6 6-6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    refresh:
      '<path d="M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'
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
          <button class="wide-button secondary" type="button" data-action="open-document">${icon('file')}打开文件</button>
          <button class="wide-button secondary" type="button" data-action="open-folder">${icon('folderOpen')}打开文件夹</button>
        </div>
        <section class="sidebar-section folder-section" id="folder-section" aria-labelledby="folder-heading" hidden>
          <div class="section-heading-row">
            <h2 id="folder-heading">文件夹</h2>
            <div class="folder-header-actions">
              <button type="button" class="folder-action-button" data-action="folder-new-file" title="在此新建文档" aria-label="在此新建文档">${icon('plus')}</button>
              <button type="button" class="folder-action-button" data-action="folder-refresh" title="刷新文件夹" aria-label="刷新文件夹">${icon('refresh')}</button>
              <button type="button" class="folder-up-button" id="folder-up-button" data-action="folder-up" title="上级目录" aria-label="上级目录" hidden>↑</button>
            </div>
          </div>
          <input id="folder-filter" class="sidebar-filter" type="search" placeholder="筛选文件…" aria-label="筛选文件夹中的文档" />
          <div class="folder-list" id="folder-list"></div>
        </section>
        <section class="sidebar-section recent-section" aria-labelledby="recent-heading">
          <div class="section-heading-row">
            <h2 id="recent-heading">最近文档</h2>
            <button type="button" class="section-text-button" id="clear-recent-button" data-action="clear-recent" hidden>清空</button>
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
          <input id="outline-filter" class="sidebar-filter" type="search" placeholder="筛选标题…" aria-label="筛选文档大纲" />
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
      <div class="tab-bar" id="tab-bar" role="tablist" aria-label="已打开文档" hidden></div>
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
      <div class="status-leading">
        <button class="status-icon-button" type="button" data-action="toggle-source-mode" aria-label="切换源码模式 (Ctrl+/)" title="切换源码模式 (Ctrl+/)" aria-pressed="false">${icon('code')}</button>
        <span id="status-message" role="status" aria-live="polite">准备写作</span>
      </div>
      <div class="status-metrics">
        <span id="editing-hint" class="editing-hint" hidden></span>
        <span id="selection-count" class="selection-count" hidden></span>
        <span id="cursor-position">第 1 行，第 1 列</span>
        <span id="character-count">0 字符</span>
        <span id="word-count">0 字词</span>
        <span id="reading-time" class="reading-time" hidden></span>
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
        <div class="dialog-icon" aria-hidden="true">${icon('sliders')}</div>
        <div class="preferences-fields">
          <h2 id="preferences-title">外观偏好</h2>
          <label class="preference-row">
            <span>正文字号</span>
            <div class="preference-control">
              <input id="pref-font-size" type="range" min="14" max="24" step="1" />
              <output id="pref-font-size-value" class="preference-value">16px</output>
            </div>
          </label>
          <label class="preference-row">
            <span>行宽（像素）</span>
            <div class="preference-control">
              <input id="pref-measure" type="range" min="560" max="2400" step="20" />
              <output id="pref-measure-value" class="preference-value">860px</output>
            </div>
          </label>
          <label class="preference-row">
            <span>正文字体</span>
            <select id="pref-font">
              <option value="sans">无衬线（现代简洁，推荐）</option>
              <option value="serif">衬线（Georgia / 宋体）</option>
              <option value="mono">等宽（Cascadia Mono）</option>
            </select>
          </label>
          <label class="preference-row">
            <span>外观主题</span>
            <select id="pref-theme">
              <option value="system">跟随系统</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </label>
          <div class="preferences-section-title">写作与保存</div>
          <label class="preference-checkbox-row">
            <input id="pref-auto-pair" type="checkbox" />
            <span>自动闭合括号与引号</span>
          </label>
          <label class="preference-checkbox-row">
            <input id="pref-auto-save" type="checkbox" />
            <span>停止输入 1.5 秒后自动保存到磁盘</span>
          </label>
          <label class="preference-checkbox-row">
            <input id="pref-restore-session" type="checkbox" />
            <span>启动时恢复上次打开的文档与文件夹</span>
          </label>
          <label class="preference-checkbox-row">
            <input id="pref-spellcheck" type="checkbox" />
            <span>英文拼写检查</span>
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
          <input id="command-input" type="search" placeholder="输入命令、@ 跳转标题、: 跳转行号…" autocomplete="off" />
          <kbd>Esc</kbd>
        </div>
        <h2 class="sr-only" id="command-title">命令面板</h2>
        <div class="command-list" id="command-list" role="listbox" aria-label="命令列表"></div>
      </div>
    </dialog>

    <dialog class="command-dialog" id="quick-open-dialog" aria-labelledby="quick-open-title">
      <div class="command-card">
        <div class="command-search-row">
          ${icon('file')}
          <label class="sr-only" for="quick-open-input">快速打开文档</label>
          <input id="quick-open-input" type="search" placeholder="输入文件名或路径快速打开…" autocomplete="off" />
          <kbd>Esc</kbd>
        </div>
        <h2 class="sr-only" id="quick-open-title">快速打开文档</h2>
        <div class="command-list" id="quick-open-list" role="listbox" aria-label="快速打开列表"></div>
      </div>
    </dialog>

    <dialog class="decision-dialog" id="input-dialog" aria-labelledby="input-dialog-title">
      <form method="dialog" class="dialog-card preferences-card">
        <div class="dialog-icon" aria-hidden="true">${icon('edit')}</div>
        <div class="preferences-fields">
          <h2 id="input-dialog-title">输入名称</h2>
          <label class="preference-row">
            <span id="input-dialog-label">名称</span>
            <input id="input-dialog-field" type="text" autocomplete="off" />
          </label>
        </div>
        <div class="dialog-actions">
          <button type="button" class="secondary-button" data-input-action="cancel">取消</button>
          <button type="submit" class="primary-button" data-input-action="confirm">确定</button>
        </div>
      </form>
    </dialog>

    <div class="drop-overlay" id="drop-overlay" aria-hidden="true">
      <div>${icon('download')}<span id="drop-overlay-label">松开以打开文档，或把图片插入当前文档</span></div>
    </div>
    <div class="context-menu" id="editor-context-menu" role="menu" aria-label="编辑操作" hidden></div>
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
  outlineFilter: document.querySelector('#outline-filter'),
  folderSection: document.querySelector('#folder-section'),
  folderHeading: document.querySelector('#folder-heading'),
  folderUp: document.querySelector('#folder-up-button'),
  folderFilter: document.querySelector('#folder-filter'),
  folderList: document.querySelector('#folder-list'),
  recent: document.querySelector('#recent-list'),
  clearRecentButton: document.querySelector('#clear-recent-button'),
  tabBar: document.querySelector('#tab-bar'),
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
  selectionCount: document.querySelector('#selection-count'),
  cursor: document.querySelector('#cursor-position'),
  characterCount: document.querySelector('#character-count'),
  wordCount: document.querySelector('#word-count'),
  readingTime: document.querySelector('#reading-time'),
  saveState: document.querySelector('#save-state'),
  decisionDialog: document.querySelector('#decision-dialog'),
  decisionTitle: document.querySelector('#decision-title'),
  decisionMessage: document.querySelector('#decision-message'),
  decisionSave: document.querySelector('#decision-save'),
  decisionDiscard: document.querySelector('#decision-discard'),
  decisionCancel: document.querySelector('#decision-cancel'),
  preferences: document.querySelector('#preferences-dialog'),
  prefFontSize: document.querySelector('#pref-font-size'),
  prefFontSizeValue: document.querySelector('#pref-font-size-value'),
  prefMeasure: document.querySelector('#pref-measure'),
  prefMeasureValue: document.querySelector('#pref-measure-value'),
  prefFont: document.querySelector('#pref-font'),
  prefTheme: document.querySelector('#pref-theme'),
  prefAutoPair: document.querySelector('#pref-auto-pair'),
  prefAutoSave: document.querySelector('#pref-auto-save'),
  prefRestoreSession: document.querySelector('#pref-restore-session'),
  prefSpellcheck: document.querySelector('#pref-spellcheck'),
  palette: document.querySelector('#command-palette'),
  commandInput: document.querySelector('#command-input'),
  commandList: document.querySelector('#command-list'),
  quickOpenDialog: document.querySelector('#quick-open-dialog'),
  quickOpenInput: document.querySelector('#quick-open-input'),
  quickOpenList: document.querySelector('#quick-open-list'),
  inputDialog: document.querySelector('#input-dialog'),
  inputDialogTitle: document.querySelector('#input-dialog-title'),
  inputDialogLabel: document.querySelector('#input-dialog-label'),
  inputDialogField: document.querySelector('#input-dialog-field'),
  dropOverlay: document.querySelector('#drop-overlay'),
  dropOverlayLabel: document.querySelector('#drop-overlay-label'),
  contextMenu: document.querySelector('#editor-context-menu')
};

const desktop = window.fucktypora;
let state = createInitialState();
let editor = null;
let applyingEditorValue = false;
let lastDirtySignal = null;
let currentRecoveryId = createRecoveryId();
let tabs = [createTab(state, { id: 'tab-initial', recoveryId: currentRecoveryId })];
let activeTabId = 'tab-initial';
let recoveryEntries = [];
let recentEntries = [];
let activeFolder = null;
let folderPinnedByUser = false;
const expandedFolders = new Map();
let folderFilterQuery = '';
let outlineFilterQuery = '';
const collapsedOutlineLines = new Set();
let recoveryTimer = null;
let autoSaveTimer = null;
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
let previewRenderGeneration = 0;
let lastCountedContent = null;
const resolveImageCache = new Map();
let externalDiskDocument = null;
let decisionResolver = null;
let decisionInvoker = null;
let inputResolver = null;
let inputInvoker = null;
let responsiveSidebarAutoCollapsed = false;
let focusSidebarSnapshot = null;
let splitRatio = 52;
let sidebarWidth = 248;
let commandSelectionIndex = 0;
let quickOpenSelectionIndex = 0;
let quickOpenEntries = [];
let recentCommandIds = [];
let themeMode = 'system';
let preferencesSnapshot = null;
let settingsSnapshot = null;
let themeSnapshot = null;
let dragDepth = 0;
const DEFAULT_PREFERENCES = Object.freeze({
  fontSize: 16,
  measure: 860,
  font: 'sans'
});
const DEFAULT_SETTINGS = Object.freeze({
  autoPair: true,
  autoSave: false,
  restoreSession: true,
  spellcheck: false
});
let editorSettings = { ...DEFAULT_SETTINGS };
const FONT_STACKS = Object.freeze({
  sans: '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif',
  serif: 'Georgia, "Noto Serif SC", "Songti SC", "STSong", serif',
  mono: '"Cascadia Mono", Consolas, "SFMono-Regular", monospace'
});
const SIDEBAR_MIN_WIDTH = 180;
const SIDEBAR_MAX_WIDTH = 640;
const narrowLayoutQuery = window.matchMedia('(max-width: 980px)');
const prefersDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');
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
      Number.isFinite(measure) && measure >= 560 && measure <= 2400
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

function syncPreferenceOutputs(preferences) {
  if (elements.prefFontSizeValue) {
    elements.prefFontSizeValue.textContent = `${preferences.fontSize}px`;
  }
  if (elements.prefMeasureValue) {
    elements.prefMeasureValue.textContent = `${preferences.measure}px`;
  }
}

function normalizeSettings(value) {
  return {
    autoPair:
      typeof value?.autoPair === 'boolean'
        ? value.autoPair
        : DEFAULT_SETTINGS.autoPair,
    autoSave:
      typeof value?.autoSave === 'boolean'
        ? value.autoSave
        : DEFAULT_SETTINGS.autoSave,
    restoreSession:
      typeof value?.restoreSession === 'boolean'
        ? value.restoreSession
        : DEFAULT_SETTINGS.restoreSession,
    spellcheck:
      typeof value?.spellcheck === 'boolean'
        ? value.spellcheck
        : DEFAULT_SETTINGS.spellcheck
  };
}

function readStoredSettings() {
  try {
    const raw = localStorage.getItem('fucktypora-settings');
    return normalizeSettings(raw ? JSON.parse(raw) : {});
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writeStoredSettings(settings) {
  try {
    localStorage.setItem('fucktypora-settings', JSON.stringify(settings));
  } catch {
    // Settings persistence is optional when storage is unavailable.
  }
}

function applySettings(settings) {
  const safe = normalizeSettings(settings);
  editorSettings = safe;
  editor?.setAutoPair?.(safe.autoPair);
  if (editor?.view?.contentDOM) {
    editor.view.contentDOM.setAttribute('spellcheck', String(safe.spellcheck));
  }
  desktop?.system?.setSpellCheck?.(safe.spellcheck);
  return safe;
}

function readPreferencesFromForm() {
  return normalizePreferences({
    fontSize: elements.prefFontSize.value,
    measure: elements.prefMeasure.value,
    font: elements.prefFont.value
  });
}

function readSettingsFromForm() {
  return normalizeSettings({
    autoPair: elements.prefAutoPair?.checked ?? DEFAULT_SETTINGS.autoPair,
    autoSave: elements.prefAutoSave?.checked ?? DEFAULT_SETTINGS.autoSave,
    restoreSession:
      elements.prefRestoreSession?.checked ?? DEFAULT_SETTINGS.restoreSession,
    spellcheck: elements.prefSpellcheck?.checked ?? DEFAULT_SETTINGS.spellcheck
  });
}

function previewPreferencesFromForm() {
  const next = readPreferencesFromForm();
  syncPreferenceOutputs(next);
  applyPreferences(next);
  if (elements.prefTheme) {
    applyTheme(elements.prefTheme.value, { persist: false });
  }
}

function openPreferences() {
  const preferences = readStoredPreferences();
  const settings = readStoredSettings();
  preferencesSnapshot = preferences;
  settingsSnapshot = settings;
  themeSnapshot = themeMode;

  elements.prefFontSize.value = String(preferences.fontSize);
  elements.prefMeasure.value = String(preferences.measure);
  elements.prefFont.value = preferences.font;
  if (elements.prefTheme) elements.prefTheme.value = themeMode;
  if (elements.prefAutoPair) elements.prefAutoPair.checked = settings.autoPair;
  if (elements.prefAutoSave) elements.prefAutoSave.checked = settings.autoSave;
  if (elements.prefRestoreSession) {
    elements.prefRestoreSession.checked = settings.restoreSession;
  }
  if (elements.prefSpellcheck) {
    elements.prefSpellcheck.checked = settings.spellcheck;
  }
  syncPreferenceOutputs(preferences);
  if (!elements.preferences.open) elements.preferences.showModal();
  elements.prefFontSize.focus();
  return true;
}

function closePreferences({ revert = false } = {}) {
  if (revert) {
    if (preferencesSnapshot) applyPreferences(preferencesSnapshot);
    if (settingsSnapshot) applySettings(settingsSnapshot);
    if (themeSnapshot) applyTheme(themeSnapshot, { persist: false });
  }
  preferencesSnapshot = null;
  settingsSnapshot = null;
  themeSnapshot = null;
  if (elements.preferences.open) elements.preferences.close();
  editor?.focus();
}

function applyPreferencesFromForm() {
  const preferences = readPreferencesFromForm();
  const settings = readSettingsFromForm();
  applyPreferences(preferences);
  writeStoredPreferences(preferences);
  applySettings(settings);
  writeStoredSettings(settings);
  if (elements.prefTheme) {
    applyTheme(elements.prefTheme.value, { persist: true });
  }
  preferencesSnapshot = null;
  settingsSnapshot = null;
  themeSnapshot = null;
  closePreferences({ revert: false });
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

function syncActiveTabSnapshot() {
  const activeTab = tabs.find((tab) => tab.id === activeTabId);
  if (!activeTab) return;
  const currentContent = editor ? editor.getValue() : state.content;
  if (currentContent !== state.content) {
    state = updateContent(state, currentContent);
  }
  activeTab.state = state;
  activeTab.recoveryId = currentRecoveryId;
  if (editor?.view) {
    activeTab.scrollTop = editor.view.scrollDOM.scrollTop;
    activeTab.selectionAnchor = editor.view.state.selection.main.anchor;
  }
}

function notifyDirtyState(force = false) {
  syncActiveTabSnapshot();
  const anyDirty = hasDirtyTabs(tabs);
  if (!force && lastDirtySignal === anyDirty) return;
  lastDirtySignal = anyDirty;
  desktop?.system?.setDirty?.(anyDirty);
}

function updateCountsNow() {
  clearTimeout(statsTimer);
  statsTimer = null;
  if (lastCountedContent === state.content) return;
  lastCountedContent = state.content;
  const chars = countCharacters(state.content);
  const words = countWords(state.content);
  elements.characterCount.textContent = `${chars} 字符`;
  elements.wordCount.textContent = `${words} 字词`;
  if (elements.readingTime) {
    if (words > 0) {
      const minutes = Math.max(1, Math.ceil(words / 350));
      elements.readingTime.hidden = false;
      elements.readingTime.textContent = `约 ${minutes} 分钟阅读`;
    } else {
      elements.readingTime.hidden = true;
      elements.readingTime.textContent = '';
    }
  }
}

function scheduleCounts() {
  clearTimeout(statsTimer);
  statsTimer = window.setTimeout(updateCountsNow, 180);
}

function refreshDocumentChrome({ immediateCounts = false } = {}) {
  elements.title.textContent = state.title || '未命名';
  elements.title.classList.toggle('is-deleted', Boolean(state.externalDeleted));
  elements.dirty.hidden = !state.dirty;
  elements.saveState.textContent = state.dirty ? '未保存' : '已保存';
  document.title = `${getDocumentLabel(state.title, state.dirty)} - FuckTypora`;
  elements.editorEmpty.hidden = Boolean(state.content.trim());
  if (immediateCounts) updateCountsNow();
  else scheduleCounts();
  renderTabBar();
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

  for (const sidebarToggle of document.querySelectorAll('[data-action="toggle-sidebar"]')) {
    sidebarToggle.setAttribute('aria-expanded', String(state.sidebarOpen));
  }
  const sourceToggle = document.querySelector('[data-action="toggle-source-mode"]');
  sourceToggle?.setAttribute('aria-pressed', String(state.viewMode === 'source'));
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

function applyEditorDocument(content, { preserveViewport = false } = {}) {
  const prevScrollTop =
    preserveViewport && editor ? editor.view.scrollDOM.scrollTop : 0;
  const prevAnchor =
    preserveViewport && editor ? editor.view.state.selection.main.anchor : 0;

  applyingEditorValue = true;
  try {
    editor?.setValue(content);
  } finally {
    applyingEditorValue = false;
  }

  if (preserveViewport && editor) {
    const nextAnchor = Math.min(prevAnchor, editor.view.state.doc.length);
    editor.view.dispatch({
      selection: { anchor: nextAnchor }
    });
    editor.view.scrollDOM.scrollTop = prevScrollTop;
    requestScrollFrame(() => {
      if (editor) editor.view.scrollDOM.scrollTop = prevScrollTop;
    });
  }

  updateEditingChrome();
  updateSelectionCount(editor?.view.state.selection.main ?? null);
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
  if (
    event.target?.closest?.(
      'input.cm-md-task-checkbox, .cm-search, .cm-panel'
    )
  ) {
    return;
  }

  const mermaidEl = event.target?.closest?.('.cm-md-mermaid[data-mermaid-from]');
  let position = null;
  if (mermaidEl && Number.isFinite(Number(mermaidEl.dataset.mermaidFrom))) {
    position = Math.min(
      Number(mermaidEl.dataset.mermaidFrom) + 3,
      editor.view.state.doc.length
    );
  } else {
    const coordsPos = editor.view.posAtCoords({
      x: event.clientX,
      y: event.clientY
    });
    position = Number.isFinite(coordsPos)
      ? coordsPos
      : editor.view.state.doc.length;
  }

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

function updateSelectionCount(selection) {
  if (!elements.selectionCount || !editor) return;
  if (!selection || selection.from === selection.to) {
    elements.selectionCount.hidden = true;
    elements.selectionCount.textContent = '';
    return;
  }
  const selected = editor.view.state.sliceDoc(selection.from, selection.to);
  const words = countWords(selected);
  const chars = countCharacters(selected);
  elements.selectionCount.hidden = false;
  elements.selectionCount.textContent = `已选 ${words} 字词 · ${chars} 字符`;
}

function scheduleAutoSave() {
  clearTimeout(autoSaveTimer);
  if (!editorSettings.autoSave || !state.dirty || !state.path) return;
  if (state.externalConflict || state.externalAcknowledged || state.externalDeleted) {
    return;
  }
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null;
    if (
      editorSettings.autoSave &&
      state.dirty &&
      state.path &&
      !state.externalConflict &&
      !state.externalAcknowledged &&
      !state.externalDeleted
    ) {
      void saveDocument(false);
    }
  }, 1500);
}

function afterContentChange() {
  refreshDocumentChrome();
  syncInstantPreviewNotice();
  scheduleOutline();
  scheduleRecovery();
  scheduleAutoSave();
  if (state.viewMode === 'split') schedulePreview();
}

function initializeEditor() {
  editor = createEditor({
    parent: elements.editorHost,
    initialValue: state.content,
    autoPair: editorSettings.autoPair,
    theme: state.theme,
    onChange(value) {
      if (applyingEditorValue) return;
      state = updateContent(state, value);
      afterContentChange();
    },
    onSelectionChange(selection, docChanged) {
      const line = editor.view.state.doc.lineAt(selection.head);
      const column = selection.head - line.from + 1;
      elements.cursor.textContent = `第 ${line.number} 行，第 ${column} 列`;
      updateSelectionCount(selection);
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
  editor.view.contentDOM.setAttribute('spellcheck', String(editorSettings.spellcheck));
  editor.view.scrollDOM.addEventListener('scroll', handleEditorScroll, {
    passive: true
  });
  editor.view.scrollDOM.addEventListener('scroll', closeEditorContextMenu, {
    passive: true
  });
  editor.view.contentDOM.addEventListener('paste', handleEditorPaste, {
    capture: true
  });
  editor.view.contentDOM.addEventListener('click', (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    const link = event.target?.closest?.('.cm-md-link[data-link-href]');
    const href = link?.getAttribute('data-link-href');
    if (!href) return;
    event.preventDefault();
    event.stopPropagation();
    void openLinkTarget(href);
  });
  elements.editorPane.addEventListener('dblclick', handleEditorDoubleClick);
  elements.editorPane.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    const linkEl = event.target?.closest?.('.cm-md-link[data-link-href]');
    const imgEl = event.target?.closest?.('.cm-md-image');
    const linkHref = linkEl?.getAttribute('data-link-href') || '';
    const imageSource =
      imgEl?.dataset?.imageSource ||
      imgEl?.querySelector('img')?.getAttribute('src') ||
      '';
    openEditorContextMenu(event.clientX, event.clientY, {
      linkHref,
      imageSource
    });
  });
  document.addEventListener('paste', handleDocumentPaste);
  updateEditingChrome();
}

const IMAGE_FILE_PATTERN = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/iu;

function imageNameFromFile(file) {
  return String(file?.name || '图片').replace(/\.[^.]+$/u, '') || '图片';
}

function insertMarkdownAtCursor(markdown, insertPos = null) {
  const view = editor?.view;
  if (!view) return false;

  const doc = view.state.doc;
  const hasExplicitPos =
    Number.isInteger(insertPos) && insertPos >= 0 && insertPos <= doc.length;
  const range = view.state.selection.main;
  const from = hasExplicitPos ? insertPos : range.from;
  const to = hasExplicitPos ? insertPos : range.to;
  const before = from > 0 ? doc.sliceString(from - 1, from) : '\n';
  // Images are blocks: keep a blank line on both sides and park the caret on
  // the empty line below, so the inserted image stays rendered instead of
  // flipping back to source just because the caret sits on it.
  const following = doc.sliceString(to, Math.min(doc.length, to + 2));
  const prefix = from === 0 || before === '\n' ? '' : '\n\n';
  const suffix = following.startsWith('\n\n') ? '' : '\n\n';
  const insert = `${prefix}${markdown}${suffix}`;

  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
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
  const decision = await askDecision({
    title: '需要先保存文档',
    message: '插入的图片会保存在文档旁的 assets/ 目录，请先保存当前文档再继续。',
    saveLabel: '保存并继续',
    cancelLabel: '取消',
    showDiscard: false
  });
  if (decision !== 'save') return false;
  setStatus('请选择保存位置以存放图片…', true);
  await saveDocument(true);
  return Boolean(state.path);
}

async function insertClipboardImage() {
  if (!(await ensureDocumentPathForImage())) {
    return false;
  }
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

async function insertDroppedImages(files, insertPos = null) {
  if (!(await ensureDocumentPathForImage())) return false;
  setStatus(`正在导入 ${files.length} 张图片…`, true);
  try {
    const blocks = [];
    for (const file of files) {
      const sourcePath = desktop.files.pathForDroppedFile(file);
      if (!sourcePath) continue;
      const image = await desktop.files.importImage(state.path, sourcePath);
      blocks.push(imageMarkdown(imageNameFromFile(file), image.markdownPath));
    }
    if (blocks.length) {
      insertMarkdownAtCursor(blocks.join('\n\n'), insertPos);
      setStatus(`已导入 ${blocks.length} 张图片到 assets/`);
    }
    return true;
  } catch (error) {
    reportError('导入图片失败', error);
    return false;
  }
}

function clipboardHasImage(event) {
  const items = [...(event.clipboardData?.items ?? [])];
  return items.some(
    (item) => item.kind === 'file' && String(item.type).startsWith('image/')
  );
}

function handleEditorPaste(event) {
  if (event.defaultPrevented || !clipboardHasImage(event)) return;
  event.preventDefault();
  event.stopPropagation();
  void insertClipboardImage();
}

function handleDocumentPaste(event) {
  if (event.defaultPrevented || elements.editorPane.contains(event.target)) return;
  if (!clipboardHasImage(event)) return;
  event.preventDefault();
  void insertClipboardImage();
}

function toggleSourceMode() {
  return setViewMode(state.viewMode === 'source' ? 'instant' : 'source');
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

function resolveTheme(mode) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return prefersDarkQuery.matches ? 'dark' : 'light';
}

function applyTheme(mode, { persist = true } = {}) {
  const normalizedMode =
    mode === 'dark' || mode === 'light' || mode === 'system' ? mode : 'system';
  themeMode = normalizedMode;
  const effectiveTheme = resolveTheme(normalizedMode);
  state = patchState(state, { theme: effectiveTheme });
  for (const tab of tabs) {
    if (tab.state) {
      tab.state = patchState(tab.state, { theme: effectiveTheme });
    }
  }
  if (persist) {
    try {
      localStorage.setItem('fucktypora-theme', normalizedMode);
    } catch {
      // Theme persistence is optional when storage is unavailable.
    }
  }
  refreshModeChrome();
  editor?.setTheme?.(effectiveTheme);
  if (state.viewMode === 'split') {
    renderPreviewNow();
  }
  desktop?.system?.setWindowTheme?.(effectiveTheme);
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

  const filter = outlineFilterQuery.trim();
  const headings = state.headings;

  if (filter) {
    const matched = headings.filter(
      (heading) => fuzzyScore(heading.text, filter) > 0
    );
    if (!matched.length) {
      const empty = document.createElement('li');
      empty.className = 'outline-empty';
      empty.textContent = '没有匹配的标题';
      elements.outline.append(empty);
      return;
    }
    for (const heading of matched) {
      const item = document.createElement('li');
      item.className = 'outline-row';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `outline-item outline-level-${heading.level}`;
      button.dataset.line = String(heading.line);
      button.textContent = heading.text;
      button.title = heading.text;
      item.append(button);
      elements.outline.append(item);
    }
    return;
  }

  let hiddenBelowLevel = Infinity;
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    if (heading.level > hiddenBelowLevel) {
      continue;
    }
    hiddenBelowLevel = Infinity;

    const hasChildren =
      index + 1 < headings.length && headings[index + 1].level > heading.level;
    const isCollapsed = hasChildren && collapsedOutlineLines.has(heading.line);
    if (isCollapsed) {
      hiddenBelowLevel = heading.level;
    }

    const item = document.createElement('li');
    item.className = 'outline-row';

    if (hasChildren) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'outline-toggle';
      toggle.dataset.outlineToggle = String(heading.line);
      toggle.setAttribute('aria-label', isCollapsed ? '展开子标题' : '折叠子标题');
      toggle.setAttribute('aria-expanded', String(!isCollapsed));
      toggle.innerHTML = icon(isCollapsed ? 'chevronRight' : 'chevronDown');
      item.append(toggle);
    }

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

async function hydratePreviewMermaid(generation) {
  const blocks = [
    ...elements.preview.querySelectorAll('.mermaid-block:not(.is-rendered)')
  ];
  if (!blocks.length) return;

  for (const block of blocks) {
    if (generation !== previewRenderGeneration) return;
    const source =
      block.querySelector('.mermaid-source code')?.textContent ??
      block.textContent ??
      '';
    const result = await renderMermaidSvg(source, { theme: state.theme });
    if (generation !== previewRenderGeneration) return;

    if (result.ok && result.svg) {
      block.innerHTML = result.svg;
      block.classList.add('is-rendered');
    } else {
      block.classList.add('is-error');
      const existing = block.querySelector('.mermaid-error-note');
      if (!existing) {
        const note = document.createElement('p');
        note.className = 'mermaid-error-note';
        note.textContent = `流程图渲染失败：${result.error || '语法错误'}`;
        block.prepend(note);
      }
    }
  }
}

function renderPreviewNow() {
  previewRenderGeneration += 1;
  const generation = previewRenderGeneration;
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
  void hydratePreviewMermaid(generation);
  if (state.viewMode === 'split') syncPreviewFromEditor();
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = window.setTimeout(renderPreviewNow, 160);
}

function appendFolderEntries(entries, depth, filterQuery, normalizedCurrent) {
  let rendered = 0;
  for (const entry of entries) {
    const childEntries = entry.isDirectory
      ? expandedFolders.get(entry.path) ?? null
      : null;
    const isExpanded = Boolean(entry.isDirectory && childEntries !== null);
    const selfMatches = !filterQuery || fuzzyScore(entry.name, filterQuery) > 0;
    const matchingChildCount =
      entry.isDirectory && childEntries
        ? childEntries.filter(
            (child) => !filterQuery || fuzzyScore(child.name, filterQuery) > 0
          ).length
        : 0;

    if (filterQuery && !selfMatches && matchingChildCount === 0) {
      continue;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = entry.isDirectory ? 'folder-item is-dir' : 'folder-item';
    button.dataset.folderPath = entry.path;
    button.dataset.isDirectory = String(Boolean(entry.isDirectory));
    button.title = entry.path;
    if (depth > 0) {
      button.style.setProperty('--tree-depth', String(depth));
    }
    if (
      !entry.isDirectory &&
      normalizedCurrent &&
      String(entry.path ?? '').toLowerCase() === normalizedCurrent
    ) {
      button.classList.add('is-active');
    }

    if (entry.isDirectory) {
      button.setAttribute('aria-expanded', String(isExpanded));
      const chevron = document.createElement('span');
      chevron.className = 'folder-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.innerHTML = icon(isExpanded ? 'chevronDown' : 'chevronRight');
      button.append(chevron);
    }

    const iconHost = document.createElement('span');
    iconHost.className = 'recent-file-icon';
    iconHost.setAttribute('aria-hidden', 'true');
    iconHost.innerHTML = icon(entry.isDirectory ? 'folder' : 'file');
    button.append(iconHost, createPlainTextElement('span', entry.name, 'folder-item-name'));
    elements.folderList.append(button);
    rendered += 1;

    if (isExpanded && childEntries.length) {
      rendered += appendFolderEntries(
        childEntries,
        depth + 1,
        filterQuery,
        normalizedCurrent
      );
    }
  }
  return rendered;
}

function renderFolderPanel() {
  if (!elements.folderSection || !elements.folderList) return;
  if (!activeFolder) {
    elements.folderSection.hidden = true;
    elements.folderList.replaceChildren();
    return;
  }

  elements.folderSection.hidden = false;
  elements.folderHeading.textContent = activeFolder.folderName || '文件夹';
  elements.folderHeading.title = activeFolder.folderPath || '';
  const parentDir = getParentDirectory(activeFolder.folderPath);
  elements.folderUp.hidden = !parentDir;

  elements.folderList.replaceChildren();
  const entries = activeFolder.entries ?? [];
  if (!entries.length) {
    elements.folderList.append(
      createPlainTextElement('p', '当前目录没有 Markdown 文件', 'recent-empty')
    );
    return;
  }

  const normalizedCurrent = String(state.path ?? '').toLowerCase();
  const rendered = appendFolderEntries(
    entries,
    0,
    folderFilterQuery.trim(),
    normalizedCurrent
  );
  if (!rendered) {
    elements.folderList.append(
      createPlainTextElement('p', '没有匹配的文件', 'recent-empty')
    );
  }
}

async function toggleFolderExpanded(dirPath) {
  if (!dirPath) return false;
  if (expandedFolders.has(dirPath)) {
    expandedFolders.delete(dirPath);
    renderFolderPanel();
    return true;
  }
  if (!desktop?.files?.listFolder) return false;
  try {
    const listing = await desktop.files.listFolder(dirPath);
    if (!listing) return false;
    expandedFolders.set(dirPath, listing.entries ?? []);
    renderFolderPanel();
    return true;
  } catch {
    return false;
  }
}

async function refreshFolderTree() {
  if (!activeFolder?.folderPath || !desktop?.files?.listFolder) return false;
  try {
    const listing = await desktop.files.listFolder(activeFolder.folderPath);
    if (listing) {
      activeFolder = listing;
    }
    const expandedPaths = [...expandedFolders.keys()];
    await Promise.all(
      expandedPaths.map(async (dirPath) => {
        try {
          const sub = await desktop.files.listFolder(dirPath);
          if (sub) expandedFolders.set(dirPath, sub.entries ?? []);
          else expandedFolders.delete(dirPath);
        } catch {
          expandedFolders.delete(dirPath);
        }
      })
    );
    renderFolderPanel();
    return true;
  } catch {
    return false;
  }
}

async function loadFolderAtPath(folderPath, { pinned = false } = {}) {
  if (!folderPath || !desktop?.files?.listFolder) return false;
  try {
    const listing = await desktop.files.listFolder(folderPath);
    if (!listing) return false;
    activeFolder = listing;
    expandedFolders.clear();
    if (pinned) folderPinnedByUser = true;
    try {
      localStorage.setItem('fucktypora-last-folder', listing.folderPath);
    } catch {
      // Optional session persistence.
    }
    void desktop.files.watchFolder?.(listing.folderPath);
    renderFolderPanel();
    return true;
  } catch {
    return false;
  }
}

async function openFolderFromDialog() {
  if (!desktop?.files?.openFolder) return false;
  try {
    const listing = await desktop.files.openFolder();
    if (!listing) return false;
    activeFolder = listing;
    expandedFolders.clear();
    folderPinnedByUser = true;
    try {
      localStorage.setItem('fucktypora-last-folder', listing.folderPath);
    } catch {
      // Optional session persistence.
    }
    void desktop.files.watchFolder?.(listing.folderPath);
    if (!state.sidebarOpen) toggleSidebar();
    setSidebarTab('files');
    renderFolderPanel();
    setStatus(`已打开文件夹 ${listing.folderName}`);
    return true;
  } catch (error) {
    reportError('打开文件夹失败', error);
    return false;
  }
}

function renderRecentDocuments() {
  renderRecentList(elements.recent, recentEntries, {
    fileIconMarkup: icon('file'),
    removeIconMarkup: icon('close'),
    currentPath: state.path
  });
  if (elements.clearRecentButton) {
    elements.clearRecentButton.hidden = recentEntries.length === 0;
  }
  renderFolderPanel();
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
    } else if (warning.kind === 'deleted') {
      const saveAs = document.createElement('button');
      saveAs.type = 'button';
      saveAs.className = 'small-button primary';
      saveAs.dataset.action = 'save-as-deleted';
      saveAs.textContent = '另存为';

      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'small-button secondary';
      dismiss.dataset.action = 'dismiss-warning';
      dismiss.dataset.warningId = warning.id;
      dismiss.textContent = '关闭提示';
      actions.append(saveAs, dismiss);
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

function finishTextInput(value) {
  if (!inputResolver) return;
  const resolve = inputResolver;
  inputResolver = null;
  if (elements.inputDialog?.open) elements.inputDialog.close();
  resolve(value);
  if (inputInvoker instanceof HTMLElement) inputInvoker.focus();
  inputInvoker = null;
}

function askTextInput({
  title = '输入名称',
  label = '名称',
  initialValue = '',
  confirmLabel = '确定'
} = {}) {
  if (!elements.inputDialog) return Promise.resolve(null);
  if (inputResolver) {
    const previous = inputResolver;
    inputResolver = null;
    previous(null);
    if (elements.inputDialog.open) elements.inputDialog.close();
  }

  elements.inputDialogTitle.textContent = title;
  elements.inputDialogLabel.textContent = label;
  elements.inputDialogField.value = String(initialValue ?? '');
  const confirmButton = elements.inputDialog.querySelector(
    '[data-input-action="confirm"]'
  );
  if (confirmButton) confirmButton.textContent = confirmLabel;
  inputInvoker = document.activeElement;

  return new Promise((resolve) => {
    inputResolver = resolve;
    if (!elements.inputDialog.open) {
      elements.inputDialog.showModal();
    }
    elements.inputDialogField.focus();
    elements.inputDialogField.select?.();
  });
}

function renderTabBar() {
  if (!elements.tabBar) return;
  if (tabs.length <= 1) {
    elements.tabBar.hidden = true;
    elements.tabBar.replaceChildren();
    return;
  }

  elements.tabBar.hidden = false;
  elements.tabBar.replaceChildren();

  for (const tab of tabs) {
    const isActive = tab.id === activeTabId;
    const item = document.createElement('div');
    item.className = isActive ? 'tab-item is-active' : 'tab-item';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tab-button';
    button.dataset.tabId = tab.id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(isActive));
    button.title = tab.state?.path || tab.state?.title || '未命名';

    button.append(
      createPlainTextElement('span', tab.state?.title || '未命名', 'tab-title')
    );
    if (tab.state?.dirty) {
      button.append(createPlainTextElement('span', '•', 'tab-dirty'));
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tab-close';
    close.dataset.closeTab = tab.id;
    close.setAttribute('aria-label', `关闭 ${tab.state?.title || '未命名'}`);
    close.title = '关闭标签页 (Ctrl+W)';
    close.innerHTML = icon('close');

    item.append(button, close);
    elements.tabBar.append(item);
  }

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'tab-add';
  add.dataset.action = 'new-document';
  add.setAttribute('aria-label', '新建标签页 (Ctrl+N)');
  add.title = '新建文档 (Ctrl+N)';
  add.innerHTML = icon('plus');
  elements.tabBar.append(add);
}

function activateTab(tabId) {
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target) return false;
  if (target.id === activeTabId) {
    editor?.focus();
    return true;
  }

  syncActiveTabSnapshot();
  clearTimeout(autoSaveTimer);
  activeTabId = target.id;
  state = patchState(target.state, {
    viewMode: state.viewMode,
    theme: state.theme,
    focused: state.focused,
    typewriter: state.typewriter,
    sidebarOpen: state.sidebarOpen,
    sidebarTab: state.sidebarTab
  });
  currentRecoveryId = target.recoveryId;
  externalDiskDocument = null;
  collapsedOutlineLines.clear();
  resolveImageCache.clear();
  lastCountedContent = null;

  applyEditorDocument(state.content);
  if (editor?.view) {
    const anchor = Math.min(
      target.selectionAnchor || 0,
      editor.view.state.doc.length
    );
    editor.view.dispatch({ selection: { anchor } });
    editor.view.scrollDOM.scrollTop = target.scrollTop || 0;
  }
  refreshDocumentChrome({ immediateCounts: true });
  syncInstantPreviewNotice();
  refreshOutlineNow();
  renderPreviewNow();
  renderBanners();
  renderRecentDocuments();
  editor?.focus();
  return true;
}

async function closeTab(tabId = activeTabId) {
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target) return false;
  if (target.id !== activeTabId) {
    activateTab(target.id);
  }

  syncActiveTabSnapshot();
  const transition = await prepareDocumentTransition();
  if (!transition.allowed) return false;
  if (transition.recoveryIdToClear) {
    await clearRecoveryById(transition.recoveryIdToClear, '恢复草稿清理失败');
  }

  const nextId = getNextActiveTabId(tabs, target.id);
  tabs = tabs.filter((tab) => tab.id !== target.id);

  if (!tabs.length) {
    const freshState = loadDocument(
      createInitialState({
        viewMode: state.viewMode,
        theme: state.theme,
        focused: state.focused,
        typewriter: state.typewriter,
        sidebarOpen: state.sidebarOpen,
        sidebarTab: state.sidebarTab
      }),
      { path: '', name: '未命名', content: '', bom: false, mtimeMs: null }
    );
    const freshTab = createTab(freshState, { recoveryId: createRecoveryId() });
    tabs = [freshTab];
    activeTabId = freshTab.id;
    state = freshState;
    currentRecoveryId = freshTab.recoveryId;
    collapsedOutlineLines.clear();
    lastCountedContent = null;
    applyEditorDocument('');
    refreshDocumentChrome({ immediateCounts: true });
    refreshOutlineNow();
    renderPreviewNow();
    renderBanners();
    renderRecentDocuments();
    editor?.focus();
    return true;
  }

  if (nextId) {
    activeTabId = null;
    activateTab(nextId);
  }
  return true;
}

function cycleTab(direction = 1) {
  if (tabs.length <= 1) return false;
  const currentIndex = tabs.findIndex((tab) => tab.id === activeTabId);
  if (currentIndex < 0) return false;
  const nextIndex = (currentIndex + direction + tabs.length) % tabs.length;
  return activateTab(tabs[nextIndex].id);
}

async function loadDocumentIntoEditor(document, { newTab = false } = {}) {
  collapsedOutlineLines.clear();
  lastCountedContent = null;
  if (newTab) {
    syncActiveTabSnapshot();
    const nextState = loadDocument(
      createInitialState({
        viewMode: state.viewMode,
        theme: state.theme,
        focused: state.focused,
        typewriter: state.typewriter,
        sidebarOpen: state.sidebarOpen,
        sidebarTab: state.sidebarTab
      }),
      document
    );
    const nextRecoveryId = createRecoveryId();
    const nextTab = createTab(nextState, { recoveryId: nextRecoveryId });
    tabs = [...tabs, nextTab];
    activeTabId = nextTab.id;
    state = nextState;
    currentRecoveryId = nextRecoveryId;
  } else {
    state = loadDocument(state, document);
    currentRecoveryId = createRecoveryId();
    const activeTab = tabs.find((tab) => tab.id === activeTabId);
    if (activeTab) {
      activeTab.state = state;
      activeTab.recoveryId = currentRecoveryId;
      activeTab.scrollTop = 0;
      activeTab.selectionAnchor = 0;
    }
  }

  externalDiskDocument = null;
  recoveryTimer && clearTimeout(recoveryTimer);
  clearTimeout(autoSaveTimer);
  applyEditorDocument(state.content);
  resolveImageCache.clear();
  refreshDocumentChrome({ immediateCounts: true });
  syncInstantPreviewNotice();
  refreshOutlineNow();
  renderPreviewNow();
  renderBanners();
  setStatus(`已打开 ${state.title}`);
  if (state.path) {
    try {
      localStorage.setItem('fucktypora-last-document', state.path);
    } catch {
      // Optional session persistence.
    }
  }
  if (state.path && !folderPinnedByUser) {
    void loadFolderAtPath(getParentDirectory(state.path));
  }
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

  const existingTab = findTabByPath(tabs, resolvedDocument?.path);
  if (existingTab) {
    activateTab(existingTab.id);
    setStatus(`已切换到 ${existingTab.state.title}`);
    return true;
  }

  syncActiveTabSnapshot();
  const activeTab = tabs.find((tab) => tab.id === activeTabId);
  await loadDocumentIntoEditor(resolvedDocument, {
    newTab: !isDisposableUntitledTab(activeTab)
  });
  return true;
}

async function openDocumentFromDialog() {
  const result = await attemptDocumentOpen({
    currentState: state,
    recoveryId: currentRecoveryId,
    openDocument: () => desktop.files.open(),
    onLoaded: loadOpenedDocument,
    onError: (error) => {
      reportError(formatOpenError(error), error);
    }
  });
  return Boolean(result.opened);
}

async function openDocumentAtPath(filePath) {
  if (!filePath) return false;
  const existingTab = findTabByPath(tabs, filePath);
  if (existingTab) {
    activateTab(existingTab.id);
    setStatus(`已切换到 ${existingTab.state.title}`);
    return true;
  }

  const result = await attemptDocumentOpen({
    currentState: state,
    recoveryId: currentRecoveryId,
    openDocument: () => desktop.files.openPath(filePath),
    onLoaded: loadOpenedDocument,
    onError: (error) => {
      reportError(formatOpenError(error), error);
    }
  });
  return Boolean(result.opened);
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
    if (state.path) {
      try {
        localStorage.setItem('fucktypora-last-document', state.path);
      } catch {
        // Optional session persistence.
      }
    }
    if (state.path && !folderPinnedByUser) {
      void loadFolderAtPath(getParentDirectory(state.path));
    }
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
    reportError(formatSaveError(error), error);
    return false;
  }
}

async function newDocument() {
  syncActiveTabSnapshot();
  const activeTab = tabs.find((tab) => tab.id === activeTabId);
  if (isDisposableUntitledTab(activeTab)) {
    editor?.focus();
    return true;
  }

  const nextState = loadDocument(
    createInitialState({
      viewMode: state.viewMode,
      theme: state.theme,
      focused: state.focused,
      typewriter: state.typewriter,
      sidebarOpen: state.sidebarOpen,
      sidebarTab: state.sidebarTab
    }),
    {
      path: '',
      name: '未命名',
      content: '',
      bom: false,
      mtimeMs: null
    }
  );
  const nextRecoveryId = createRecoveryId();
  const nextTab = createTab(nextState, { recoveryId: nextRecoveryId });
  tabs = [...tabs, nextTab];
  activeTabId = nextTab.id;
  state = nextState;
  currentRecoveryId = nextRecoveryId;
  externalDiskDocument = null;
  collapsedOutlineLines.clear();
  lastCountedContent = null;
  applyEditorDocument('');
  refreshDocumentChrome({ immediateCounts: true });
  refreshOutlineNow();
  renderPreviewNow();
  renderBanners();
  renderRecentDocuments();
  setStatus('已新建文档');
  editor?.focus();
  return true;
}

async function buildCurrentExportPayload(extension) {
  const rawBody = renderMarkdown(editor?.getValue() ?? state.content);
  if (state.content.trim() && !rawBody.trim()) {
    return null;
  }
  const body = await hydrateMermaidInHtml(rawBody, {
    theme: extension === 'pdf' ? 'light' : state.theme
  });
  const prefs = readStoredPreferences();
  const title = state.title.replace(/\.(?:md|markdown|txt)$/i, '') || '未命名';
  const html = buildExportHtml({
    title,
    body,
    fontStack: FONT_STACKS[prefs.font],
    fontSize: prefs.fontSize,
    measure: prefs.measure
  });
  return {
    html,
    defaultPath: `${title}.${extension}`,
    documentPath: state.path,
    inlineImages: true
  };
}

async function exportHtml() {
  const payload = await buildCurrentExportPayload('html');
  if (!payload) {
    reportError('导出失败：文档没有可安全导出的内容', new Error('Empty sanitized output'));
    return false;
  }

  try {
    const result = await desktop.files.exportHtml(payload);
    if (result) setStatus(`已导出 ${result}`);
    return Boolean(result);
  } catch (error) {
    reportError('导出 HTML 失败', error);
    return false;
  }
}

async function exportPdf() {
  if (!desktop?.files?.exportPdf) {
    reportError('当前环境不支持导出 PDF', new Error('exportPdf unavailable'));
    return false;
  }
  const payload = await buildCurrentExportPayload('pdf');
  if (!payload) {
    reportError('导出失败：文档没有可安全导出的内容', new Error('Empty sanitized output'));
    return false;
  }

  setStatus('正在导出 PDF…', true);
  try {
    const result = await desktop.files.exportPdf(payload);
    if (result) setStatus(`已导出 ${result}`);
    else setStatus('已取消导出 PDF');
    return Boolean(result);
  } catch (error) {
    reportError('导出 PDF 失败', error);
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

function markExternalFileDeleted() {
  if (state.externalDeleted) return;
  externalDiskDocument = null;
  state = removeWarning(state, 'external');
  state = patchState(state, {
    externalDeleted: true,
    externalConflict: false
  });
  state = addWarning(state, {
    id: 'external-deleted',
    kind: 'deleted',
    message: '该文件已从磁盘删除或移动。'
  });
  refreshDocumentChrome();
  renderBanners();
}

async function checkExternalChanges() {
  if (!state.path || externalCheckBusy || !desktop?.files?.peek) return;
  externalCheckBusy = true;

  try {
    const info = await desktop.files.info(state.path);
    if (!info) {
      markExternalFileDeleted();
      return;
    }

    if (state.externalDeleted) {
      state = patchState(state, { externalDeleted: false });
      state = removeWarning(state, 'external-deleted');
      refreshDocumentChrome();
      renderBanners();
    }

    if (state.mtimeMs !== null && Number(info.mtimeMs) === Number(state.mtimeMs)) {
      return;
    }

    const diskDocument = await desktop.files.peek(state.path);
    if (!diskDocument) return;

    if (diskDocument.content !== state.content) {
      if (!state.dirty) {
        state = loadDocument(state, diskDocument);
        externalDiskDocument = null;
        applyEditorDocument(state.content, { preserveViewport: true });
        refreshDocumentChrome({ immediateCounts: true });
        syncInstantPreviewNotice();
        refreshOutlineNow();
        renderPreviewNow();
        renderBanners();
        setStatus('磁盘文件已更新，已自动重新载入');
        return;
      }

      externalDiskDocument = diskDocument;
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
    if (error?.code === 'ENOENT' || /\bENOENT\b/u.test(String(error?.message ?? ''))) {
      markExternalFileDeleted();
    } else {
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
  { id: 'quick-open', group: '文件', label: '快速打开文档…', hint: 'Ctrl+P', run: openQuickOpen },
  { id: 'open-folder', group: '文件', label: '打开文件夹…', hint: '', run: openFolderFromDialog },
  { id: 'save-document', group: '文件', label: '保存', hint: 'Ctrl+S', run: saveDocument },
  { id: 'save-as', group: '文件', label: '另存为', hint: 'Ctrl+Shift+S', run: () => saveDocument(true) },
  { id: 'close-tab', group: '文件', label: '关闭当前标签页', hint: 'Ctrl+W', run: () => closeTab() },
  { id: 'export-html', group: '文件', label: '导出为 HTML', hint: 'Ctrl+Shift+E', run: exportHtml },
  { id: 'export-pdf', group: '文件', label: '导出为 PDF', hint: 'Ctrl+Shift+D', run: exportPdf },
  { id: 'next-tab', group: '视图', label: '切换到下一个标签页', hint: 'Ctrl+Tab', run: () => cycleTab(1) },
  { id: 'prev-tab', group: '视图', label: '切换到上一个标签页', hint: 'Ctrl+Shift+Tab', run: () => cycleTab(-1) },
  { id: 'toggle-source', group: '视图', label: '切换即时 / 源码模式', hint: 'Ctrl+/', run: toggleSourceMode },
  { id: 'toggle-sidebar', group: '视图', label: '显示 / 隐藏侧边栏', hint: 'Ctrl+Shift+L', run: toggleSidebar },
  { id: 'instant-mode', group: '视图', label: '切换到即时模式', hint: 'Ctrl+Shift+1', run: () => setViewMode('instant') },
  { id: 'source-mode', group: '视图', label: '切换到源码模式', hint: 'Ctrl+Shift+2', run: () => setViewMode('source') },
  { id: 'split-mode', group: '视图', label: '切换到分栏模式', hint: 'Ctrl+Shift+3', run: () => setViewMode('split') },
  { id: 'system-theme', group: '视图', label: '跟随系统主题', hint: '', run: () => applyTheme('system') || true },
  { id: 'light-theme', group: '视图', label: '使用浅色主题', hint: '', run: () => applyTheme('light') || true },
  { id: 'dark-theme', group: '视图', label: '使用深色主题', hint: '', run: () => applyTheme('dark') || true },
  { id: 'toggle-theme', group: '视图', label: '切换浅色 / 深色主题', hint: 'Ctrl+Shift+T', run: toggleTheme },
  { id: 'toggle-focus', group: '视图', label: '专注模式', hint: 'F8', run: toggleFocus },
  { id: 'toggle-typewriter', group: '视图', label: '打字机模式', hint: 'F9', run: toggleTypewriter },
  { id: 'preferences', group: '视图', label: '外观偏好设置…', hint: 'Ctrl+,', run: openPreferences },
  { id: 'heading-1', group: '段落', label: '一级标题', hint: 'Ctrl+1', run: () => setHeadingLevel(editor?.view, 1) },
  { id: 'heading-2', group: '段落', label: '二级标题', hint: 'Ctrl+2', run: () => setHeadingLevel(editor?.view, 2) },
  { id: 'heading-3', group: '段落', label: '三级标题', hint: 'Ctrl+3', run: () => setHeadingLevel(editor?.view, 3) },
  { id: 'heading-4', group: '段落', label: '四级标题', hint: 'Ctrl+4', run: () => setHeadingLevel(editor?.view, 4) },
  { id: 'heading-5', group: '段落', label: '五级标题', hint: 'Ctrl+5', run: () => setHeadingLevel(editor?.view, 5) },
  { id: 'heading-6', group: '段落', label: '六级标题', hint: 'Ctrl+6', run: () => setHeadingLevel(editor?.view, 6) },
  { id: 'paragraph', group: '段落', label: '普通正文段落', hint: 'Ctrl+0', run: () => setHeadingLevel(editor?.view, 0) },
  { id: 'blockquote', group: '段落', label: '引用块', hint: 'Ctrl+Shift+Q', run: () => toggleBlockquote(editor?.view) },
  { id: 'code-block', group: '段落', label: '代码块', hint: 'Ctrl+Shift+K', run: () => insertCodeBlock(editor?.view) },
  { id: 'unordered-list', group: '段落', label: '无序列表', hint: 'Ctrl+Shift+]', run: () => toggleList(editor?.view, false) },
  { id: 'ordered-list', group: '段落', label: '有序列表', hint: 'Ctrl+Shift+[', run: () => toggleList(editor?.view, true) },
  { id: 'task', group: '段落', label: '任务列表', hint: 'Ctrl+Shift+X', run: () => toggleTaskAtCursor(editor?.view) },
  { id: 'insert-table', group: '段落', label: '插入表格', hint: 'Ctrl+T', run: () => insertTable(editor?.view) },
  { id: 'bold', group: '格式', label: '加粗', hint: 'Ctrl+B', run: () => wrapSelection(editor?.view, '**', '粗体') },
  { id: 'italic', group: '格式', label: '斜体', hint: 'Ctrl+I', run: () => wrapSelection(editor?.view, '*', '斜体') },
  { id: 'strike', group: '格式', label: '删除线', hint: 'Alt+Shift+5', run: () => wrapSelection(editor?.view, '~~', '删除线') },
  { id: 'inline-code', group: '格式', label: '行内代码', hint: 'Ctrl+Shift+`', run: () => wrapSelection(editor?.view, '`', '代码') },
  { id: 'link', group: '格式', label: '插入链接', hint: 'Ctrl+K', run: () => insertLink(editor?.view) },
  { id: 'clear-format', group: '格式', label: '清除格式', hint: 'Ctrl+\\', run: () => clearInlineFormatting(editor?.view) },
  { id: 'select-line', group: '编辑', label: '选中当前行', hint: 'Ctrl+L', run: () => selectCurrentLine(editor?.view) },
  { id: 'line-below', group: '编辑', label: '下方插入空行', hint: 'Ctrl+Enter', run: () => insertLineBelow(editor?.view) },
  { id: 'find', group: '编辑', label: '在当前文档中查找', hint: 'Ctrl+F', run: () => editor && openSearchPanel(editor.view) },
  { id: 'show-about', group: '帮助', label: '关于 FuckTypora', hint: '', run: showAbout }
];

function showAbout() {
  void desktop?.system?.about?.();
  return true;
}

const commandById = new Map(commandDefinitions.map((command) => [command.id, command]));

function readRecentCommandIds() {
  try {
    const raw = localStorage.getItem('fucktypora-recent-commands');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id) => commandById.has(id)).slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

function recordRecentCommand(commandId) {
  if (commandId === 'open-palette' || commandId === 'quick-open') return;
  recentCommandIds = [
    commandId,
    ...recentCommandIds.filter((id) => id !== commandId)
  ].slice(0, 5);
  try {
    localStorage.setItem(
      'fucktypora-recent-commands',
      JSON.stringify(recentCommandIds)
    );
  } catch {
    // Optional history persistence.
  }
}

async function runCommand(commandId) {
  const command = commandById.get(commandId);
  if (!command) return false;
  const result = await command.run();
  if (result !== false) {
    recordRecentCommand(commandId);
  }
  return result !== false;
}

function commandButtons() {
  return [...elements.commandList.querySelectorAll('.command-item')];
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

function createCommandItemButton({ label, hint = '', dataset = {} }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'command-item';
  button.setAttribute('role', 'option');
  for (const [key, value] of Object.entries(dataset)) {
    button.dataset[key] = String(value);
  }
  button.innerHTML = `<span>${escapeHtml(label)}</span>${
    hint ? `<kbd>${escapeHtml(hint)}</kbd>` : ''
  }`;
  return button;
}

function renderCommandList(query = '') {
  const raw = String(query ?? '');
  const trimmed = raw.trim();
  elements.commandList.replaceChildren();

  if (trimmed.startsWith('@')) {
    const headingQuery = trimmed.slice(1).trim();
    const matched = state.headings
      .map((heading) => ({
        heading,
        score: headingQuery ? fuzzyScore(heading.text, headingQuery) : 1
      }))
      .filter((item) => item.score > 0);

    if (!matched.length) {
      elements.commandList.append(
        createPlainTextElement('p', '没有匹配的标题', 'command-empty')
      );
      commandSelectionIndex = -1;
      return;
    }

    const label = document.createElement('div');
    label.className = 'command-group-label';
    label.textContent = '跳转到标题';
    elements.commandList.append(label);

    for (const { heading } of matched) {
      elements.commandList.append(
        createCommandItemButton({
          label: `${'  '.repeat(Math.max(0, heading.level - 1))}${heading.text}`,
          hint: `H${heading.level} · 第 ${heading.line} 行`,
          dataset: { paletteLine: heading.line }
        })
      );
    }
    selectCommand(0);
    return;
  }

  if (trimmed.startsWith(':')) {
    const totalLines = editor?.view.state.doc.lines ?? 1;
    const requested = Number.parseInt(trimmed.slice(1).trim(), 10);
    const targetLine = Number.isFinite(requested)
      ? Math.min(Math.max(requested, 1), totalLines)
      : 1;
    const label = document.createElement('div');
    label.className = 'command-group-label';
    label.textContent = '跳转到行';
    elements.commandList.append(label);
    elements.commandList.append(
      createCommandItemButton({
        label: `跳转到第 ${targetLine} 行（共 ${totalLines} 行）`,
        hint: `:${targetLine}`,
        dataset: { paletteLine: targetLine }
      })
    );
    selectCommand(0);
    return;
  }

  if (!trimmed) {
    const recentSet = new Set(recentCommandIds);
    if (recentCommandIds.length) {
      const heading = document.createElement('div');
      heading.className = 'command-group-label';
      heading.textContent = '最近使用';
      elements.commandList.append(heading);
      for (const id of recentCommandIds) {
        const command = commandById.get(id);
        if (!command) continue;
        elements.commandList.append(
          createCommandItemButton({
            label: command.label,
            hint: command.hint,
            dataset: { commandId: command.id }
          })
        );
      }
    }

    let currentGroup = '';
    for (const command of commandDefinitions) {
      if (recentSet.has(command.id)) continue;
      if (command.group !== currentGroup) {
        currentGroup = command.group;
        const heading = document.createElement('div');
        heading.className = 'command-group-label';
        heading.textContent = currentGroup;
        elements.commandList.append(heading);
      }
      elements.commandList.append(
        createCommandItemButton({
          label: command.label,
          hint: command.hint,
          dataset: { commandId: command.id }
        })
      );
    }
    selectCommand(0);
    return;
  }

  const scored = commandDefinitions
    .map((command) => ({
      command,
      score: Math.max(
        fuzzyScore(command.label, trimmed),
        fuzzyScore(command.group, trimmed),
        fuzzyScore(command.id, trimmed),
        fuzzyScore(command.hint, trimmed)
      )
    }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score);

  if (!scored.length) {
    elements.commandList.append(
      createPlainTextElement('p', '没有匹配的命令', 'command-empty')
    );
    commandSelectionIndex = -1;
    return;
  }

  for (const { command } of scored) {
    elements.commandList.append(
      createCommandItemButton({
        label: command.label,
        hint: command.hint,
        dataset: { commandId: command.id }
      })
    );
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

function quickOpenButtons() {
  return [...elements.quickOpenList.querySelectorAll('[data-quick-open-path]')];
}

function selectQuickOpen(index) {
  const buttons = quickOpenButtons();
  if (!buttons.length) {
    quickOpenSelectionIndex = -1;
    return;
  }
  const next = Math.min(Math.max(index, 0), buttons.length - 1);
  quickOpenSelectionIndex = next;
  buttons.forEach((button, buttonIndex) => {
    const selected = buttonIndex === next;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
    if (selected) button.scrollIntoView?.({ block: 'nearest' });
  });
}

function renderQuickOpenList(query = '') {
  if (!elements.quickOpenList) return;
  const trimmed = String(query ?? '').trim();
  const scored = quickOpenEntries
    .map((entry) => ({
      entry,
      score: trimmed
        ? Math.max(
            fuzzyScore(entry.name, trimmed),
            fuzzyScore(entry.subtitle || entry.path, trimmed)
          )
        : 1
    }))
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 40);

  elements.quickOpenList.replaceChildren();
  if (!scored.length) {
    elements.quickOpenList.append(
      createPlainTextElement('p', '没有匹配的文档', 'command-empty')
    );
    quickOpenSelectionIndex = -1;
    return;
  }

  for (const { entry } of scored) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'command-item quick-open-item';
    button.dataset.quickOpenPath = entry.path;
    button.setAttribute('role', 'option');
    button.title = entry.path;
    const sub = entry.subtitle || getCompactDirectory(entry.path);
    button.innerHTML = `<span class="quick-open-name">${escapeHtml(
      entry.name
    )}</span>${
      sub ? `<span class="quick-open-path">${escapeHtml(sub)}</span>` : ''
    }`;
    elements.quickOpenList.append(button);
  }
  selectQuickOpen(0);
}

async function openQuickOpen() {
  if (!elements.quickOpenDialog) return false;
  const seen = new Set();
  const combined = [];

  for (const entry of recentEntries) {
    const key = String(entry.path ?? '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    combined.push({
      name: entry.name,
      path: entry.path,
      subtitle: getCompactDirectory(entry.path)
    });
  }

  if (activeFolder?.folderPath && desktop?.files?.listFolderFiles) {
    try {
      const folderFiles = await desktop.files.listFolderFiles(activeFolder.folderPath);
      for (const entry of folderFiles ?? []) {
        const key = String(entry.path ?? '').toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        combined.push({
          name: entry.name,
          path: entry.path,
          subtitle: entry.relativePath || getCompactDirectory(entry.path)
        });
      }
    } catch {
      // Keep recent entries when folder listing fails.
    }
  }

  quickOpenEntries = combined;
  elements.quickOpenInput.value = '';
  renderQuickOpenList();
  if (!elements.quickOpenDialog.open) {
    elements.quickOpenDialog.showModal();
  }
  elements.quickOpenInput.focus();
  return true;
}

function closeQuickOpen() {
  if (elements.quickOpenDialog?.open) elements.quickOpenDialog.close();
  editor?.focus();
}

function closeEditorContextMenu() {
  if (!elements.contextMenu || elements.contextMenu.hidden) return;
  elements.contextMenu.hidden = true;
  elements.contextMenu.replaceChildren();
}

async function copyTextToClipboard(text, statusMessage) {
  try {
    await navigator.clipboard?.writeText?.(String(text ?? ''));
    if (statusMessage) setStatus(statusMessage);
    return true;
  } catch {
    return false;
  }
}

async function runClipboardEditAction(action) {
  const view = editor?.view;
  if (!view) return false;
  view.focus();
  if (action === 'selectAll') {
    view.dispatch({
      selection: { anchor: 0, head: view.state.doc.length }
    });
    return true;
  }
  if (desktop?.system?.editAction) {
    return desktop.system.editAction(action);
  }
  const { from, to } = view.state.selection.main;
  if ((action === 'copy' || action === 'cut') && from !== to) {
    const selected = view.state.sliceDoc(from, to);
    await navigator.clipboard?.writeText?.(selected);
    if (action === 'cut') {
      view.dispatch({ changes: { from, to, insert: '' }, selection: { anchor: from } });
    }
    return true;
  }
  if (action === 'paste') {
    const text = await navigator.clipboard?.readText?.();
    if (typeof text === 'string') {
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length }
      });
    }
    return true;
  }
  return false;
}

const CONTEXT_MENU_GROUPS = [
  [
    { label: '撤销', hint: 'Ctrl+Z', run: () => editor && undo(editor.view) },
    { label: '重做', hint: 'Ctrl+Y', run: () => editor && redo(editor.view) },
    { label: '剪切', hint: 'Ctrl+X', run: () => runClipboardEditAction('cut') },
    { label: '复制', hint: 'Ctrl+C', run: () => runClipboardEditAction('copy') },
    { label: '粘贴', hint: 'Ctrl+V', run: () => runClipboardEditAction('paste') },
    { label: '全选', hint: 'Ctrl+A', run: () => runClipboardEditAction('selectAll') }
  ],
  [
    { commandId: 'bold', label: '加粗', hint: 'Ctrl+B' },
    { commandId: 'italic', label: '斜体', hint: 'Ctrl+I' },
    { commandId: 'strike', label: '删除线', hint: 'Alt+Shift+5' },
    { commandId: 'inline-code', label: '行内代码', hint: 'Ctrl+Shift+`' },
    { commandId: 'link', label: '插入链接', hint: 'Ctrl+K' },
    { commandId: 'clear-format', label: '清除格式', hint: 'Ctrl+\\' }
  ],
  [
    { commandId: 'heading-1', label: '一级标题', hint: 'Ctrl+1' },
    { commandId: 'heading-2', label: '二级标题', hint: 'Ctrl+2' },
    { commandId: 'heading-3', label: '三级标题', hint: 'Ctrl+3' },
    { commandId: 'paragraph', label: '普通段落', hint: 'Ctrl+0' }
  ],
  [
    { commandId: 'blockquote', label: '引用块', hint: 'Ctrl+Shift+Q' },
    { commandId: 'code-block', label: '代码块', hint: 'Ctrl+Shift+K' },
    { commandId: 'unordered-list', label: '无序列表', hint: 'Ctrl+Shift+]' },
    { commandId: 'ordered-list', label: '有序列表', hint: 'Ctrl+Shift+[' },
    { commandId: 'task', label: '任务列表', hint: 'Ctrl+Shift+X' },
    { commandId: 'insert-table', label: '插入表格', hint: 'Ctrl+T' }
  ],
  [
    { commandId: 'toggle-source', label: '切换源码模式', hint: 'Ctrl+/' }
  ]
];

function openContextMenu(clientX, clientY, groups) {
  const menu = elements.contextMenu;
  if (!menu) return;
  menu.replaceChildren();

  groups.forEach((group, groupIndex) => {
    if (groupIndex > 0) {
      const divider = document.createElement('div');
      divider.className = 'context-menu-separator';
      divider.setAttribute('role', 'separator');
      menu.append(divider);
    }
    group.forEach((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'context-menu-item';
      button.setAttribute('role', 'menuitem');
      if (item.commandId) button.dataset.contextCommand = item.commandId;
      else button.dataset.contextCustom = item.label;
      button.innerHTML = `<span>${escapeHtml(item.label)}</span>${
        item.hint ? `<kbd>${escapeHtml(item.hint)}</kbd>` : ''
      }`;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        closeEditorContextMenu();
        if (item.commandId) void runCommand(item.commandId);
        else void item.run?.();
      });
      menu.append(button);
    });
  });

  menu.hidden = false;
  const width = menu.offsetWidth || 220;
  const height = menu.offsetHeight || 360;
  const maxLeft = Math.max(8, (window.innerWidth || 1280) - width - 8);
  const maxTop = Math.max(8, (window.innerHeight || 800) - height - 8);
  menu.style.left = `${Math.min(Math.max(8, clientX), maxLeft)}px`;
  menu.style.top = `${Math.min(Math.max(8, clientY), maxTop)}px`;
  menu.querySelector('.context-menu-item')?.focus();
}

function openEditorContextMenu(clientX, clientY, { linkHref = '', imageSource = '' } = {}) {
  const groups = [];
  const contextItems = [];
  if (linkHref) {
    contextItems.push(
      { label: '打开链接', run: () => openLinkTarget(linkHref) },
      { label: '复制链接地址', run: () => copyTextToClipboard(linkHref, '已复制链接地址') }
    );
  }
  if (imageSource) {
    contextItems.push({
      label: '复制图片路径',
      run: () => copyTextToClipboard(imageSource, '已复制图片路径')
    });
    if (
      desktop?.files?.revealImage &&
      !/^(?:https?:|data:|blob:)/iu.test(imageSource)
    ) {
      contextItems.push({
        label: '在资源管理器中显示图片',
        run: () => desktop.files.revealImage(state.path, imageSource)
      });
    }
  }
  if (contextItems.length) {
    groups.push(contextItems);
  }
  groups.push(...CONTEXT_MENU_GROUPS);
  openContextMenu(clientX, clientY, groups);
}

async function createMarkdownFileInFolder(targetFolderPath) {
  if (!targetFolderPath || !desktop?.files?.createInFolder) return false;
  const name = await askTextInput({
    title: '新建 Markdown 文档',
    label: '文件名',
    initialValue: '未命名.md',
    confirmLabel: '创建'
  });
  if (!name || !name.trim()) return false;
  try {
    const created = await desktop.files.createInFolder(targetFolderPath, name);
    await refreshFolderTree();
    if (created?.path) {
      await openDocumentAtPath(created.path);
    }
    return true;
  } catch (error) {
    reportError(String(error?.message || '创建文件失败'), error);
    return false;
  }
}

async function renameFolderEntry(entry) {
  if (!entry?.path || !desktop?.files?.rename) return false;
  const nextName = await askTextInput({
    title: '重命名文档',
    label: '新文件名',
    initialValue: entry.name,
    confirmLabel: '重命名'
  });
  if (!nextName || !nextName.trim()) return false;
  try {
    const result = await desktop.files.rename(entry.path, nextName);
    const oldKey = entry.path.toLowerCase();
    for (const tab of tabs) {
      if (String(tab.state?.path ?? '').toLowerCase() === oldKey) {
        tab.state = patchState(tab.state, {
          path: result.newPath,
          title: result.name
        });
        if (tab.id === activeTabId) {
          state = tab.state;
        }
      }
    }
    if (String(state.path ?? '').toLowerCase() === oldKey) {
      try {
        localStorage.setItem('fucktypora-last-document', result.newPath);
      } catch {
        // Optional session persistence.
      }
    }
    refreshDocumentChrome();
    await Promise.all([refreshFolderTree(), loadRecentDocuments()]);
    setStatus(`已重命名为 ${result.name}`);
    return true;
  } catch (error) {
    reportError(String(error?.message || '重命名失败'), error);
    return false;
  }
}

async function trashFolderEntry(entry) {
  if (!entry?.path || !desktop?.files?.trash) return false;
  const decision = await askDecision({
    title: '移至回收站？',
    message: `确定要将“${entry.name}”移至回收站吗？`,
    saveLabel: '移至回收站',
    cancelLabel: '取消',
    showDiscard: false
  });
  if (decision !== 'save') return false;
  try {
    await desktop.files.trash(entry.path);
    if (String(state.path ?? '').toLowerCase() === entry.path.toLowerCase()) {
      markExternalFileDeleted();
    }
    await Promise.all([refreshFolderTree(), loadRecentDocuments()]);
    setStatus(`已将 ${entry.name} 移至回收站`);
    return true;
  } catch (error) {
    reportError('删除文件失败', error);
    return false;
  }
}

function openFolderContextMenu(clientX, clientY, entry) {
  if (!entry?.path) return;
  if (entry.isDirectory) {
    openContextMenu(clientX, clientY, [
      [
        {
          label: '在此新建 Markdown',
          run: () => createMarkdownFileInFolder(entry.path)
        },
        {
          label: '进入此目录',
          run: () => loadFolderAtPath(entry.path, { pinned: true })
        },
        {
          label: '在资源管理器中显示',
          run: () => desktop?.files?.reveal?.(entry.path)
        }
      ]
    ]);
    return;
  }

  openContextMenu(clientX, clientY, [
    [
      { label: '打开', run: () => openDocumentAtPath(entry.path) },
      { label: '重命名…', run: () => renameFolderEntry(entry) },
      {
        label: '在资源管理器中显示',
        run: () => desktop?.files?.reveal?.(entry.path)
      }
    ],
    [{ label: '移至回收站', run: () => trashFolderEntry(entry) }]
  ]);
}

async function openLinkTarget(rawHref) {
  const href = String(rawHref ?? '').trim();
  if (!href) return;
  if (href.startsWith('#')) {
    let id = href.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // Keep the raw fragment when it is not valid percent-encoding.
    }
    if (state.viewMode === 'split') {
      const target =
        [...elements.preview.querySelectorAll('[id]')].find(
          (element) => element.id === id
        ) || document.getElementById(id);
      target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    if (editor) {
      const used = new Set();
      const matched = extractHeadings(editor.getValue()).find((heading) => {
        const base = slugifyHeading(heading.text) || 'section';
        let slug = base;
        let suffix = 1;
        while (used.has(slug)) {
          slug = `${base}-${suffix}`;
          suffix += 1;
        }
        used.add(slug);
        return slug === id;
      });
      if (matched) jumpToLine(editor.view, matched.line);
    }
    return;
  }

  try {
    await desktop.system.openExternal(href);
  } catch (error) {
    reportError('无法打开外部链接', error);
  }
}

function handleKeyboard(event) {
  if (event.defaultPrevented) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const shift = event.shiftKey;
  let commandId = null;

  if (event.key === 'Escape' && elements.contextMenu && !elements.contextMenu.hidden) {
    event.preventDefault();
    closeEditorContextMenu();
    editor?.focus();
    return;
  }

  if (
    event.key === 'Escape' &&
    state.viewMode === 'instant' &&
    editor?.isEditing()
  ) {
    event.preventDefault();
    exitInstantEditing();
    return;
  }

  if (event.key === 'F11' || event.key === 'F8') commandId = 'toggle-focus';
  else if (event.key === 'F9') commandId = 'toggle-typewriter';
  else if (event.key === 'Escape' && state.focused) {
    event.preventDefault();
    toggleFocus();
    return;
  } else if (ctrl && shift && event.code === 'KeyS') commandId = 'save-as';
  else if (ctrl && shift && event.code === 'KeyP') commandId = 'open-palette';
  else if (ctrl && !shift && event.code === 'KeyP') commandId = 'quick-open';
  else if (ctrl && shift && event.code === 'KeyD') commandId = 'export-pdf';
  else if (ctrl && !shift && event.code === 'KeyW') commandId = 'close-tab';
  else if (ctrl && shift && event.key === 'Tab') commandId = 'prev-tab';
  else if (ctrl && !shift && event.key === 'Tab') commandId = 'next-tab';
  else if (ctrl && shift && event.code === 'KeyT') commandId = 'toggle-theme';
  else if (ctrl && shift && event.code === 'KeyL') commandId = 'toggle-sidebar';
  else if (ctrl && !shift && event.code === 'Slash') commandId = 'toggle-source';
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
    await openLinkTarget(rawHref.startsWith('#') ? rawHref : anchor.href);
  });

  document.addEventListener('pointerdown', (event) => {
    if (elements.contextMenu && !elements.contextMenu.hidden) {
      if (!elements.contextMenu.contains(event.target)) {
        closeEditorContextMenu();
      }
    }
  });
  window.addEventListener('blur', closeEditorContextMenu);

  elements.contextMenu?.addEventListener('keydown', (event) => {
    const items = [...elements.contextMenu.querySelectorAll('.context-menu-item')];
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1 + items.length) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeEditorContextMenu();
      editor?.focus();
    }
  });

  elements.folderList?.addEventListener('contextmenu', (event) => {
    const folderItem = event.target.closest('[data-folder-path]');
    if (!folderItem) return;
    event.preventDefault();
    event.stopPropagation();
    openFolderContextMenu(event.clientX, event.clientY, {
      path: folderItem.dataset.folderPath,
      name:
        folderItem.querySelector('.folder-item-name')?.textContent ||
        folderItem.dataset.folderPath,
      isDirectory: folderItem.dataset.isDirectory === 'true'
    });
  });

  elements.folderFilter?.addEventListener('input', () => {
    folderFilterQuery = elements.folderFilter.value;
    renderFolderPanel();
  });

  elements.outlineFilter?.addEventListener('input', () => {
    outlineFilterQuery = elements.outlineFilter.value;
    renderOutline();
  });

  root.addEventListener('click', async (event) => {
    const prefAction = event.target.closest('[data-pref-action]');
    if (prefAction) {
      const action = prefAction.dataset.prefAction;
      if (action === 'cancel') closePreferences({ revert: true });
      else if (action === 'save') return;
      else if (action === 'reset') {
        elements.prefFontSize.value = String(DEFAULT_PREFERENCES.fontSize);
        elements.prefMeasure.value = String(DEFAULT_PREFERENCES.measure);
        elements.prefFont.value = DEFAULT_PREFERENCES.font;
        if (elements.prefTheme) elements.prefTheme.value = 'system';
        if (elements.prefAutoPair) elements.prefAutoPair.checked = DEFAULT_SETTINGS.autoPair;
        if (elements.prefAutoSave) elements.prefAutoSave.checked = DEFAULT_SETTINGS.autoSave;
        if (elements.prefRestoreSession) {
          elements.prefRestoreSession.checked = DEFAULT_SETTINGS.restoreSession;
        }
        if (elements.prefSpellcheck) {
          elements.prefSpellcheck.checked = DEFAULT_SETTINGS.spellcheck;
        }
        previewPreferencesFromForm();
      }
      return;
    }

    const closeTabButton = event.target.closest('[data-close-tab]');
    if (closeTabButton) {
      event.stopPropagation();
      void closeTab(closeTabButton.dataset.closeTab);
      return;
    }

    const tabButton = event.target.closest('[data-tab-id]');
    if (tabButton) {
      activateTab(tabButton.dataset.tabId);
      return;
    }

    const decision = event.target.closest('[data-decision]');
    if (decision) {
      finishDecision(decision.dataset.decision);
      return;
    }

    const paletteLineButton = event.target.closest('[data-palette-line]');
    if (paletteLineButton && editor) {
      const line = Number(paletteLineButton.dataset.paletteLine);
      closeCommandPalette();
      jumpToLine(editor.view, line);
      updateActiveOutline(line);
      if (state.viewMode === 'split') {
        requestScrollFrame(() => {
          requestScrollFrame(syncPreviewFromEditor);
        });
      }
      return;
    }

    const quickOpenButton = event.target.closest('[data-quick-open-path]');
    if (quickOpenButton) {
      const targetPath = quickOpenButton.dataset.quickOpenPath;
      closeQuickOpen();
      if (targetPath) void openDocumentAtPath(targetPath);
      return;
    }

    const commandButton = event.target.closest('[data-command-id]');
    if (commandButton) {
      const commandId = commandButton.dataset.commandId;
      closeCommandPalette();
      void runCommand(commandId);
      return;
    }

    const folderItem = event.target.closest('[data-folder-path]');
    if (folderItem) {
      const targetPath = folderItem.dataset.folderPath;
      if (folderItem.dataset.isDirectory === 'true') {
        void toggleFolderExpanded(targetPath);
      } else if (targetPath) {
        void openDocumentAtPath(targetPath);
      }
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

    const outlineToggle = event.target.closest('[data-outline-toggle]');
    if (outlineToggle) {
      event.stopPropagation();
      const line = Number(outlineToggle.dataset.outlineToggle);
      if (collapsedOutlineLines.has(line)) collapsedOutlineLines.delete(line);
      else collapsedOutlineLines.add(line);
      renderOutline();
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
      case 'toggle-source-mode':
        toggleSourceMode();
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
      case 'open-folder':
        void openFolderFromDialog();
        break;
      case 'folder-new-file':
        if (activeFolder?.folderPath) {
          void createMarkdownFileInFolder(activeFolder.folderPath);
        }
        break;
      case 'folder-refresh':
        void refreshFolderTree();
        break;
      case 'clear-recent':
        if (desktop?.files?.clearRecent) {
          try {
            await desktop.files.clearRecent();
            await loadRecentDocuments();
            setStatus('已清空最近文档');
          } catch (error) {
            reportError('清空最近文档失败', error);
          }
        }
        break;
      case 'folder-up':
        if (activeFolder?.folderPath) {
          const parent = getParentDirectory(activeFolder.folderPath);
          if (parent) void loadFolderAtPath(parent, { pinned: true });
        }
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
      case 'save-as-deleted':
        void saveDocument(true);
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
    const button = event.target.closest('.command-item');
    if (!button) return;
    const buttons = commandButtons();
    const index = buttons.indexOf(button);
    if (index >= 0 && index !== commandSelectionIndex) selectCommand(index);
  });

  elements.quickOpenDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeQuickOpen();
  });
  elements.quickOpenInput?.addEventListener('input', () => {
    renderQuickOpenList(elements.quickOpenInput.value);
  });
  elements.quickOpenInput?.addEventListener('keydown', (event) => {
    const buttons = quickOpenButtons();
    if (!buttons.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      selectQuickOpen(quickOpenSelectionIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      selectQuickOpen(quickOpenSelectionIndex - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectQuickOpen(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectQuickOpen(buttons.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      (buttons[quickOpenSelectionIndex] ?? buttons[0]).click();
    }
  });
  elements.quickOpenList?.addEventListener('pointermove', (event) => {
    const button = event.target.closest('[data-quick-open-path]');
    if (!button) return;
    const buttons = quickOpenButtons();
    const index = buttons.indexOf(button);
    if (index >= 0 && index !== quickOpenSelectionIndex) selectQuickOpen(index);
  });

  elements.inputDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishTextInput(null);
  });
  elements.inputDialog?.addEventListener('submit', (event) => {
    event.preventDefault();
    finishTextInput(elements.inputDialogField?.value ?? '');
  });
  elements.inputDialog
    ?.querySelector('[data-input-action="cancel"]')
    ?.addEventListener('click', () => finishTextInput(null));

  elements.decisionDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishDecision('cancel');
  });
  elements.preferences.addEventListener('cancel', (event) => {
    event.preventDefault();
    closePreferences({ revert: true });
  });
  elements.preferences.addEventListener('submit', (event) => {
    event.preventDefault();
    applyPreferencesFromForm();
  });
  elements.prefFontSize?.addEventListener('input', previewPreferencesFromForm);
  elements.prefMeasure?.addEventListener('input', previewPreferencesFromForm);
  elements.prefFont?.addEventListener('change', previewPreferencesFromForm);
  elements.prefTheme?.addEventListener('change', previewPreferencesFromForm);
  prefersDarkQuery.addEventListener?.('change', () => {
    if (themeMode === 'system') {
      applyTheme('system', { persist: false });
    }
  });
  window.addEventListener('keydown', handleKeyboard);

  function describeDragPayload(dataTransfer) {
    const fileItems = [...(dataTransfer?.items ?? [])].filter(
      (item) => item.kind === 'file'
    );
    if (!fileItems.length) {
      return '松开以打开文档，或把图片插入当前文档';
    }
    const imageCount = fileItems.filter((item) =>
      String(item.type).startsWith('image/')
    ).length;
    if (imageCount > 0 && imageCount === fileItems.length) {
      return imageCount === 1
        ? '松开以插入图片'
        : `松开以插入 ${imageCount} 张图片`;
    }
    if (imageCount === 0) {
      return '松开以打开文档';
    }
    return '松开以打开文档，或把图片插入当前文档';
  }

  function hideDropOverlay() {
    dragDepth = 0;
    elements.dropOverlay.classList.remove('is-visible');
  }

  window.addEventListener('dragenter', (event) => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    dragDepth += 1;
    if (elements.dropOverlayLabel) {
      elements.dropOverlayLabel.textContent = describeDragPayload(event.dataTransfer);
    }
    elements.dropOverlay.classList.add('is-visible');
  });
  window.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    if (dragDepth > 0) dragDepth -= 1;
    if (dragDepth === 0) {
      hideDropOverlay();
    }
  });
  window.addEventListener('dragend', hideDropOverlay);
  window.addEventListener('blur', hideDropOverlay);
  window.addEventListener('drop', async (event) => {
    event.preventDefault();
    hideDropOverlay();
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length || !desktop?.files?.pathForDroppedFile) return;

    const imageFiles = files.filter(
      (file) =>
        file.type?.startsWith('image/') ||
        IMAGE_FILE_PATTERN.test(file.name || '')
    );
    if (imageFiles.length) {
      let dropPos = null;
      if (editor?.view?.posAtCoords && (event.clientX > 0 || event.clientY > 0)) {
        try {
          dropPos = editor.view.posAtCoords({
            x: event.clientX,
            y: event.clientY
          });
        } catch {
          dropPos = null;
        }
      }
      await insertDroppedImages(
        imageFiles,
        Number.isInteger(dropPos) ? dropPos : null
      );
      return;
    }

    const filePath = desktop.files.pathForDroppedFile(files[0]);
    if (filePath) {
      const opened = await openDocumentAtPath(filePath);
      if (opened && files.length > 1) {
        setStatus(`一次只能打开一个文档，已打开 ${files[0].name || state.title}`);
      }
    }
  });

  desktop?.events?.onOpenPath?.((filePath) => {
    void openDocumentAtPath(filePath);
  });
  desktop?.events?.onFolderChanged?.((folderPath) => {
    if (
      activeFolder?.folderPath &&
      String(folderPath || '').toLowerCase() ===
        activeFolder.folderPath.toLowerCase()
    ) {
      void refreshFolderTree();
    }
  });
  desktop?.events?.onMenuCommand?.((command) => {
    void runCommand(command);
  });
  desktop?.events?.onCloseRequest?.(async () => {
    syncActiveTabSnapshot();
    const dirtyTabs = tabs.filter((tab) => tab.state?.dirty);
    if (!dirtyTabs.length) {
      desktop.system.resolveClose(true);
      return;
    }

    if (dirtyTabs.length === 1) {
      if (dirtyTabs[0].id !== activeTabId) {
        activateTab(dirtyTabs[0].id);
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
      return;
    }

    const decision = await askDecision({
      title: '退出前保存？',
      message: `当前有 ${dirtyTabs.length} 个标签页包含未保存的更改。`,
      saveLabel: '全部保存',
      discardLabel: '全部放弃'
    });
    if (decision === 'cancel') {
      desktop.system.resolveClose(false);
      return;
    }
    if (decision === 'save') {
      for (const tab of dirtyTabs) {
        activateTab(tab.id);
        if (!(await saveDocument())) {
          desktop.system.resolveClose(false);
          return;
        }
      }
    } else if (decision === 'discard') {
      for (const tab of dirtyTabs) {
        await clearRecoveryById(tab.recoveryId, '');
      }
    }
    desktop.system.resolveClose(true);
  });
}

async function initialize() {
  const runtimePlatform = desktop?.system?.platform || '';
  if (runtimePlatform && elements.frame) {
    elements.frame.dataset.platform = runtimePlatform;
  }
  recentCommandIds = readRecentCommandIds();
  let savedThemeMode = 'system';
  try {
    const rawTheme = localStorage.getItem('fucktypora-theme');
    if (rawTheme === 'dark' || rawTheme === 'light' || rawTheme === 'system') {
      savedThemeMode = rawTheme;
    }
  } catch {
    savedThemeMode = 'system';
  }
  themeMode = savedThemeMode;
  const effectiveTheme = resolveTheme(savedThemeMode);
  state = patchState(state, { theme: effectiveTheme });
  desktop?.system?.setWindowTheme?.(effectiveTheme);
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
  editorSettings = readStoredSettings();
  syncResponsiveSidebar();
  narrowLayoutQuery.addEventListener('change', syncResponsiveSidebar);
  initializeEditor();
  applySettings(editorSettings);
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
  } else if (editorSettings.restoreSession) {
    let lastFolder = '';
    let lastDoc = '';
    try {
      lastFolder = localStorage.getItem('fucktypora-last-folder') || '';
      lastDoc = localStorage.getItem('fucktypora-last-document') || '';
    } catch {
      lastFolder = '';
      lastDoc = '';
    }
    if (lastFolder) {
      await loadFolderAtPath(lastFolder, { pinned: true });
    }
    if (lastDoc && desktop?.files?.openPath) {
      try {
        const doc = await desktop.files.openPath(lastDoc);
        if (doc) await loadOpenedDocument(doc);
      } catch {
        // Ignore missing last-session file quietly.
      }
    }
  }
  externalTimer = window.setInterval(() => {
    void checkExternalChanges();
  }, 3000);
  editor?.focus();
}

void initialize();
