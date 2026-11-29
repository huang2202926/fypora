# FuckTypora Markdown Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and package an original Windows Markdown editor with a Typora-inspired single-column writing experience.

**Architecture:** Electron owns native windows, dialogs and filesystem access behind a narrow preload bridge. A vanilla renderer hosts CodeMirror 6 for Markdown source and decorations, markdown-it for sanitized preview/export, and a small state layer that coordinates files, recovery and view modes.

**Tech Stack:** Electron, electron-vite, CodeMirror 6, markdown-it, DOMPurify, highlight.js, Vitest, electron-builder.

**Spec:** `docs/superpowers/specs/2026-11-19-fucktypora-markdown-editor-design.md`

## Global Constraints

- Windows is the only required desktop platform.
- The app must start with `npm start` after `npm install`.
- Electron must use `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`.
- Renderer code must never receive `fs`, `child_process`, arbitrary IPC channels or unrestricted Node.js.
- External links open in the system browser after validating `https:` or `http:`.
- All persistence is local; no telemetry, account, cloud sync or network API.
- Do not copy Typora source code, icons, fonts, theme files, screenshots or brand artwork.
- User-edited Markdown source is the single source of truth. Preview decoration must never rewrite the document.
- UI text is Simplified Chinese. Code and public APIs use English identifiers.
- Use semantic design tokens, visible keyboard focus, reduced-motion support and WCAG AA body text contrast.
- Tests use Vitest and must not require a live Electron window.
- Maximum recent files is 12. Recovery autosave delay is 800ms.

---

### Task 1: Foundation, secure main process and preload contract

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `electron.vite.config.mjs`
- Create: `src/main/index.js`
- Create: `src/preload/index.js`
- Create: `src/renderer/index.html`
- Create: `src/renderer/app.js`
- Create: `vitest.config.js`

**Interfaces:**
- Consumes: nothing.
- Produces: package scripts `dev`, `start`, `test`, `build`, `dist:win`; `window.fucktypora` preload API with `files`, `recovery`, `system`, and `events` namespaces; renderer mount point `#app`.

- [ ] **Step 1: Create package metadata and install dependencies**

```json
{
  "name": "fucktypora-markdown-editor",
  "version": "0.1.0",
  "description": "A calm local Markdown editor for Windows",
  "main": "out/main/index.js",
  "type": "module",
  "scripts": {
    "dev": "electron-vite dev",
    "start": "electron-vite preview",
    "test": "vitest run",
    "test:watch": "vitest",
    "build": "electron-vite build",
    "dist:win": "npm run build && electron-builder --win portable"
  }
}
```

Run:

```powershell
npm install @codemirror/commands @codemirror/lang-markdown @codemirror/language @codemirror/language-data @codemirror/search @codemirror/state @codemirror/view dompurify highlight.js markdown-it
npm install -D electron electron-builder electron-vite jsdom vite vitest
```

Expected: `package-lock.json` is generated and `npm ls --depth=0` exits 0.

- [ ] **Step 2: Add the secure BrowserWindow**

Use `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and a preload path resolved from the bundled main file. Development loads `process.env.ELECTRON_RENDERER_URL`; production loads `../renderer/index.html`.

```js
const win = new BrowserWindow({
  width: 1280,
  height: 820,
  minWidth: 860,
  minHeight: 580,
  backgroundColor: '#f7f2e8',
  titleBarStyle: 'hiddenInset',
  webPreferences: {
    preload: join(__dirname, '../preload/index.js'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true
  }
});
```

- [ ] **Step 3: Expose the fixed preload API**

```js
contextBridge.exposeInMainWorld('fucktypora', {
  files: {
    open: () => ipcRenderer.invoke('file:open'),
    openPath: (path) => ipcRenderer.invoke('file:open-path', path),
    save: (payload) => ipcRenderer.invoke('file:save', payload),
    saveAs: (payload) => ipcRenderer.invoke('file:save-as', payload),
    recent: () => ipcRenderer.invoke('file:recent'),
    removeRecent: (path) => ipcRenderer.invoke('file:remove-recent', path),
    info: (path) => ipcRenderer.invoke('file:info', path),
    toFileUrl: (path) => ipcRenderer.invoke('file:to-url', path)
  },
  recovery: {
    write: (entry) => ipcRenderer.invoke('recovery:write', entry),
    list: () => ipcRenderer.invoke('recovery:list'),
    clear: (id) => ipcRenderer.invoke('recovery:clear', id)
  },
  system: {
    setDirty: (dirty) => ipcRenderer.send('document:set-dirty', Boolean(dirty)),
    resolveClose: (allow) => ipcRenderer.send('window:resolve-close', Boolean(allow)),
    openExternal: (url) => ipcRenderer.invoke('system:open-external', url)
  },
  events: {
    onMenuCommand: (callback) => ipcRenderer.on('menu:command', (_event, command) => callback(command)),
    onCloseRequest: (callback) => ipcRenderer.on('window:close-request', callback),
    onOpenPath: (callback) => ipcRenderer.on('file:open-from-shell', (_event, path) => callback(path))
  }
});
```

- [ ] **Step 4: Add the renderer entry shell**

`src/renderer/index.html` loads `/app.js`, contains `<div id="app">`, and uses a Content Security Policy allowing only bundled scripts, local styles, `data:` images and `file:` images.

- [ ] **Step 5: Run foundation checks**

Run: `npm test -- --passWithNoTests`

Expected: Vitest exits 0 with no failures.

Run: `npm run build`

Expected: `out/main/index.js`, `out/preload/index.js` and `out/renderer/index.html` exist.

- [ ] **Step 6: Commit**

```powershell
git add package.json package-lock.json .gitignore electron.vite.config.mjs vitest.config.js src
git commit -m "feat: scaffold secure Electron editor shell"
```

---

### Task 2: File, recent-document and recovery services

**Files:**
- Create: `src/main/file-service.js`
- Create: `src/main/recovery-service.js`
- Create: `src/main/ipc.js`
- Create: `tests/main/file-service.test.js`
- Create: `tests/main/recovery-service.test.js`
- Modify: `src/main/index.js`
- Modify: `src/preload/index.js`

**Interfaces:**
- Consumes: preload API from Task 1.
- Produces:
  - `decodeMarkdown(buffer) -> { text, encoding: 'utf8', bom: boolean }`
  - `encodeMarkdown(text, { bom = false }) -> Buffer`
  - `normalizeRecentFiles(entries, limit = 12) -> Array<{ path, name, openedAt }>`
  - `FileService` methods `openDialog()`, `openPath(path)`, `save({ path, content, bom })`, `saveAs({ content, defaultPath, bom })`, `readRecent()`, `removeRecent(path)`, `getInfo(path)`, `toFileUrl(path)`.
  - `RecoveryService` methods `write(entry)`, `list()`, `clear(id)`.

- [ ] **Step 1: Write failing file-service tests**

```js
import { describe, expect, it } from 'vitest';
import { Buffer } from 'node:buffer';
import { decodeMarkdown, encodeMarkdown, normalizeRecentFiles } from '../../src/main/file-service.js';

describe('Markdown encoding', () => {
  it('round-trips UTF-8 and preserves the BOM', () => {
    const encoded = encodeMarkdown('# 标题\n', { bom: true });
    expect(decodeMarkdown(encoded)).toEqual({ text: '# 标题\n', encoding: 'utf8', bom: true });
  });

  it('deduplicates recent files, most recent first, with a 12 item limit', () => {
    const entries = Array.from({ length: 14 }, (_, index) => ({
      path: `C:\\notes\\${index}.md`,
      name: `${index}.md`,
      openedAt: index
    }));
    entries.push({ path: 'C:\\notes\\13.md', name: '13.md', openedAt: 99 });
    const result = normalizeRecentFiles(entries);
    expect(result).toHaveLength(12);
    expect(result[0].path).toBe('C:\\notes\\13.md');
  });
});
```

Run: `npm test -- tests/main/file-service.test.js`

Expected: FAIL because `src/main/file-service.js` does not exist.

- [ ] **Step 2: Implement encoding and recent-file normalization**

Reject buffers containing a NUL byte before the first decoded text segment. Use UTF-8 with BOM detection by bytes `EF BB BF`. Sort recent files descending by numeric `openedAt`, deduplicate by normalized path and slice to 12.

- [ ] **Step 3: Write failing recovery tests**

```js
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RecoveryService } from '../../src/main/recovery-service.js';

const dirs = [];
afterEach(async () => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))));

it('writes, lists and clears a recovery entry', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fucktypora-recovery-'));
  dirs.push(dir);
  const service = new RecoveryService(dir);
  await service.write({ id: 'draft-1', title: '草稿', path: '', content: '# 未保存', updatedAt: 1 });
  expect(await service.list()).toHaveLength(1);
  await service.clear('draft-1');
  expect(await service.list()).toEqual([]);
});

it('ignores corrupt recovery records', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fucktypora-recovery-'));
  dirs.push(dir);
  const service = new RecoveryService(dir);
  await service.write({ id: 'broken', title: '', path: '', content: 'x', updatedAt: 1 });
  const file = join(dir, 'broken.json');
  await (await import('node:fs/promises')).writeFile(file, '{broken', 'utf8');
  expect(await service.list()).toEqual([]);
});
```

- [ ] **Step 4: Implement recovery and IPC**

Sanitize recovery IDs to `[a-zA-Z0-9_-]`, write atomically through a temporary sibling file then rename, and read records independently so one corrupt JSON file does not fail startup.

Register IPC handlers only in `src/main/ipc.js`. Validate paths are absolute strings. `saveAs` filters `.md`, `.markdown` and `.txt`. `getInfo` returns `{ path, name, size, mtimeMs }` or `null`.

- [ ] **Step 5: Run tests**

Run: `npm test -- tests/main/file-service.test.js tests/main/recovery-service.test.js`

Expected: all tests pass.

- [ ] **Step 6: Commit**

```powershell
git add src/main src/preload tests/main
git commit -m "feat: add secure local file and recovery services"
```

---

### Task 3: Markdown rendering, sanitization and outline extraction

**Files:**
- Create: `src/renderer/preview.js`
- Create: `src/renderer/outline.js`
- Create: `tests/renderer/preview.test.js`
- Create: `tests/renderer/outline.test.js`

**Interfaces:**
- Consumes: nothing from native services.
- Produces:
  - `renderMarkdown(source, options = {}) -> string`
  - `extractHeadings(source) -> Array<{ level, text, line, id }>`
  - `buildHeadingId(text, occurrence = 0) -> string`
  - `resolveHeadingAtLine(headings, line) -> heading | null`

- [ ] **Step 1: Write failing rendering tests**

```js
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../src/renderer/preview.js';

describe('renderMarkdown', () => {
  it('renders common Markdown and task lists', () => {
    const html = renderMarkdown('# 标题\n\n- [x] 完成\n\n| A | B |\n|---|---|\n| 1 | 2 |');
    expect(html).toContain('<h1>标题</h1>');
    expect(html).toContain('task-list-item');
    expect(html).toContain('<table>');
  });

  it('removes scripts, event handlers and javascript links', () => {
    const html = renderMarkdown('<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('javascript:');
  });
});
```

Run: `npm test -- tests/renderer/preview.test.js`

Expected: FAIL because the module does not exist.

- [ ] **Step 2: Implement markdown rendering**

Create a single `markdown-it` instance with `html: false`, `linkify: true`, `typographer: false`, and `highlight` using `highlight.js.highlightAuto`. Render task-list checkboxes as disabled inputs with an accessible label. Sanitize with DOMPurify using `FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed']` and `FORBID_ATTR: ['style', 'onerror', 'onload']`.

`options.resolveImageSrc(src)` may transform a relative image path; the fallback returns the original string. Do not add inline event handlers.

- [ ] **Step 3: Write failing outline tests**

```js
import { describe, expect, it } from 'vitest';
import { extractHeadings, resolveHeadingAtLine } from '../../src/renderer/outline.js';

it('extracts ATX headings and disambiguates duplicates', () => {
  const headings = extractHeadings('# 标题\n正文\n## 小节\n# 标题');
  expect(headings.map(({ level, text, line }) => ({ level, text, line }))).toEqual([
    { level: 1, text: '标题', line: 1 },
    { level: 2, text: '小节', line: 3 },
    { level: 1, text: '标题', line: 4 }
  ]);
  expect(headings[0].id).not.toBe(headings[2].id);
});

it('returns the most recent heading at or above a line', () => {
  const headings = extractHeadings('# A\n## B\n正文');
  expect(resolveHeadingAtLine(headings, 3)?.text).toBe('B');
});
```

- [ ] **Step 4: Implement outline extraction**

Ignore fenced code blocks. Match 1–6 leading `#` characters followed by whitespace. Strip trailing closing hashes and inline Markdown. Generate stable, URL-safe IDs with duplicate suffixes such as `标题-2`. Return one-based source line numbers.

- [ ] **Step 5: Run tests and commit**

Run: `npm test -- tests/renderer/preview.test.js tests/renderer/outline.test.js`

Expected: all tests pass.

```powershell
git add src/renderer/preview.js src/renderer/outline.js tests/renderer
git commit -m "feat: add safe Markdown preview and outline"
```

---

### Task 4: CodeMirror editor, commands and live Markdown styling

**Files:**
- Create: `src/renderer/editor.js`
- Create: `src/renderer/instant-preview.js`
- Create: `src/renderer/commands.js`
- Create: `tests/renderer/commands.test.js`

**Interfaces:**
- Consumes: no renderer UI state.
- Produces:
  - `createEditor({ parent, initialValue, onChange, onSelectionChange, onSave }) -> { view, getValue, setValue, focus, setMode, destroy }`
  - `wrapSelection(view, marker, placeholder) -> boolean`
  - `insertLink(view) -> boolean`
  - `toggleTaskAtCursor(view) -> boolean`
  - `jumpToLine(view, lineNumber) -> void`
  - `createInstantPreview({ getMode }) -> Extension`

- [ ] **Step 1: Write failing command tests using an editor factory**

```js
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { wrapSelection } from '../../src/renderer/commands.js';

it('wraps selected text and keeps selection over the content', () => {
  const parent = document.createElement('div');
  const view = new EditorView({ state: EditorState.create({ doc: 'hello' }), parent });
  view.dispatch({ selection: { anchor: 0, head: 5 } });
  expect(wrapSelection(view, '**', '粗体')).toBe(true);
  expect(view.state.doc.toString()).toBe('**hello**');
  view.destroy();
});
```

Run: `npm test -- tests/renderer/commands.test.js`

Expected: FAIL because the module does not exist.

- [ ] **Step 2: Implement editor identity and commands**

Use Markdown language support, line numbers, active-line highlighting, history, default keymap, history keymap, search keymap and custom shortcuts for bold, italic, link and save. Disable line numbers and gutters in instant mode; enable them in source and split modes.

`wrapSelection` must remove matching markers when the selection is already wrapped, otherwise wrap and leave the content selected. `insertLink` inserts `[文字](https://)` and selects the URL placeholder unless text is selected.

- [ ] **Step 3: Implement cursor-aware live styling**

Build a `ViewPlugin` that adds `Decoration.line` classes for headings 1–6, blockquotes and fenced-code lines, and `Decoration.mark` classes for emphasis, strong text, inline code and links. Style Markdown punctuation with a `cm-md-mark` class. Do not use `Decoration.replace` and never dispatch document changes from the decoration plugin.

For headings, mark the full line with one of `cm-md-heading-1` through `cm-md-heading-6`. For a selected line containing bold/italic markers, add a `cm-md-cursor-context` class so CSS can reveal the raw markers more strongly.

- [ ] **Step 4: Expose editor controls**

`setMode(mode)` accepts `instant`, `source`, or `split`. Editor state, undo history and document text must survive mode changes. `jumpToLine` clamps the supplied line to valid bounds, scrolls it into view and focuses the editor.

- [ ] **Step 5: Run tests and commit**

Run: `npm test -- tests/renderer/commands.test.js`

Expected: all command tests pass.

```powershell
git add src/renderer/editor.js src/renderer/instant-preview.js src/renderer/commands.js tests/renderer/commands.test.js
git commit -m "feat: add CodeMirror writing surface and commands"
```

---

### Task 5: Application state, UI controls, files, recovery and split preview

**Files:**
- Create: `src/renderer/state.js`
- Modify: `src/renderer/app.js`
- Modify: `src/renderer/index.html`
- Modify: `src/main/ipc.js`
- Modify: `tests/renderer/commands.test.js`

**Interfaces:**
- Consumes all earlier modules and `window.fucktypora`.
- Produces: working application UI, keyboard commands, open/save flows, unsaved confirmation, recent files, recovery prompt, outline navigation, focus/typewriter modes and HTML export.

- [ ] **Step 1: Implement the document state reducer**

State shape:

```js
{
  path: '',
  title: '未命名',
  content: '',
  savedContent: '',
  dirty: false,
  viewMode: 'instant',
  theme: 'light',
  focused: false,
  typewriter: false,
  sidebarOpen: true,
  warnings: [],
  headings: [],
  status: ''
}
```

- [ ] **Step 2: Build the semantic UI shell**

Include a menubar-equivalent header, sidebar, editor host, preview pane, empty/recovery banner, confirmation dialog and command palette. Icon buttons use inline SVG with `aria-label` and `title`. Give editor, outline items and dialogs stable IDs for testing and automation.

- [ ] **Step 3: Wire native file operations**

On open/save, update state only after the native promise resolves. Compute dirty by exact content inequality with `savedContent`. Set `window.fucktypora.system.setDirty` whenever dirty changes. On open failure, retain the current document and show an error status.

- [ ] **Step 4: Wire recovery and external modification**

After 800ms of continuous editing, write a recovery entry. Clear it after successful save. Poll `files.info(path)` every 3000ms while a path exists; if `mtimeMs` differs from the last known value and content differs from disk, present a non-blocking banner with “重新载入” and “保留当前版本”.

On startup, list recovery entries and show a restore banner. Restoring loads the newest entry into the current empty document. Discarding clears only the selected recovery entry.

- [ ] **Step 5: Wire view modes, outline, theme and export**

Rebuild the outline on a 120ms debounce. Clicking an outline item jumps to its line. Split mode renders a sanitized preview on a 160ms debounce. Export creates a complete HTML document and saves through a `text/html` save dialog; refuse export when sanitization returns empty for non-empty input.

- [ ] **Step 6: Implement all shortcuts from the spec**

Register global commands in one map and use `event.preventDefault()` only for handled shortcuts. Format commands call the editor command helpers. Mode switching, theme switching, focus mode, save and open must work while the editor has focus.

- [ ] **Step 7: Run focused and full tests**

Run: `npm test`

Expected: all tests pass.

Run: `npm run build`

Expected: main, preload and renderer bundles build without errors.

- [ ] **Step 8: Commit**

```powershell
git add src/main src/preload src/renderer tests
git commit -m "feat: integrate editor workflows and document state"
```

---

### Task 6: Visual system, responsive desktop layout and accessibility

**Files:**
- Create: `src/renderer/styles.css`
- Modify: `src/renderer/index.html`
- Modify: `src/renderer/app.js`

- [ ] **Step 1: Add design tokens**

Define light and dark semantic variables for surfaces, text, muted text, border, accent, danger, focus ring, editor measure and status bar. Body text must meet 4.5:1 contrast.

- [ ] **Step 2: Implement the three-pane layout**

Use CSS grid: sidebar 248px, editor flexible with a centered measure of 720–780px, preview flexible in split mode. At widths below 980px collapse the sidebar and stack source/preview vertically in split mode. Never allow horizontal page scrolling at 125% Windows scaling.

- [ ] **Step 3: Implement writing typography**

Use local font stacks only. Headings have a clear descending scale; paragraphs use 1.75 line-height and sensible paragraph spacing. Style blockquotes, task lists, tables, inline code and fenced code blocks. Keep the editor visually borderless and the status bar quiet.

- [ ] **Step 4: Add focus, dialog and motion behavior**

Every button and interactive element gets `:focus-visible` with a 2px focus ring and offset. Dialogs use native `<dialog>`, trap focus while open, close on Escape only when cancellation is safe, and restore focus to the invoking control.

Animations use 120–240ms ease transitions. Under `prefers-reduced-motion: reduce`, transitions and scroll behavior become instant. Focus mode hides the sidebar and most top-bar labels while leaving all commands available through the menu button and keyboard.

- [ ] **Step 5: Build and visually inspect**

Run: `npm start`

Open the application at 1440×900, 1024×768 and 860×580 logical sizes. Capture screenshots of light instant mode, dark split mode, focus mode and the unsaved dialog. Confirm no clipped buttons, horizontal overflow or focus hidden behind fixed UI.

- [ ] **Step 6: Commit**

```powershell
git add src/renderer
git commit -m "feat: add FuckTypora visual system and responsive layout"
```

---

### Task 7: Docs, automated acceptance and Windows packaging

**Files:**
- Create: `README.md`
- Create: `tests/app-state.test.js`
- Create: `build/icon.svg`
- Modify: `package.json`
- Modify: `.gitignore`

- [ ] **Step 1: Add state acceptance tests**

Test:

- content difference sets dirty;
- returning to saved content clears dirty;
- open error leaves content unchanged;
- successful save updates path and saved content;
- recent-file and recovery labels are safe plain text.

Run: `npm test -- tests/app-state.test.js`

Expected: FAIL before the state assertions are implemented, then PASS after state helpers match the spec.

- [ ] **Step 2: Add Windows packaging configuration**

Configure electron-builder `appId: "io.fucktypora.editor"`, product name `"FuckTypora"`, artifact name `"FuckTypora-${version}-${arch}.${ext}"`, Windows target portable and NSIS, and icon `build/icon.svg`. Exclude tests, docs and source maps from the packaged files.

- [ ] **Step 3: Write the README**

Document:

- `npm install`;
- `npm run dev` for development;
- `npm start` for a built preview;
- `npm test`;
- `npm run dist:win`;
- the shortcut table from the spec;
- local-only data and recovery behavior;
- the intentional differences from Typora and original-assets statement.

- [ ] **Step 4: Run complete verification**

Run:

```powershell
npm test
npm run build
npm run dist:win
```

Expected: tests pass, app builds and a Windows artifact appears under `dist/`.

- [ ] **Step 5: Manual smoke test**

Launch the packaged artifact. Create a document containing a heading, bold text, quote, task list, table, link and code block. Save, close, reopen, switch all three view modes, toggle both themes, export HTML and trigger the unsaved-changes dialog. Record any failures in the implementer report and fix them before final review.

- [ ] **Step 6: Commit**

```powershell
git add README.md build package.json package-lock.json .gitignore tests/app-state.test.js
git commit -m "docs: add usage and Windows distribution"
```
