export const DEFAULT_STATE = Object.freeze({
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
  sidebarTab: 'files',
  warnings: [],
  headings: [],
  status: '',
  encoding: 'utf8',
  bom: false,
  mtimeMs: null,
  externalConflict: false,
  externalAcknowledged: false,
  externalDeleted: false
});

export function createInitialState(overrides = {}) {
  return {
    ...DEFAULT_STATE,
    warnings: [],
    headings: [],
    ...overrides
  };
}

export function patchState(state, patch) {
  return {
    ...state,
    ...patch
  };
}

export function updateContent(state, content) {
  const nextContent = String(content ?? '');
  return patchState(state, {
    content: nextContent,
    dirty: nextContent !== state.savedContent
  });
}

export function loadDocument(state, document) {
  const content = String(document?.content ?? '');
  const fallbackTitle = document?.name || '未命名';

  return patchState(state, {
    path: String(document?.path ?? ''),
    title: fallbackTitle,
    content,
    savedContent: content,
    dirty: false,
    encoding: document?.encoding === 'utf8' ? 'utf8' : 'utf8',
    bom: Boolean(document?.bom),
    mtimeMs: Number.isFinite(Number(document?.mtimeMs))
      ? Number(document.mtimeMs)
      : null,
    externalConflict: false,
    externalAcknowledged: false,
    externalDeleted: false,
    warnings: state.warnings.filter(
      (warning) => warning.kind !== 'external' && warning.kind !== 'deleted'
    )
  });
}

export function markDocumentSaved(state, document, latestContent = state.content) {
  const content = String(latestContent ?? '');
  const savedContent = String(document?.content ?? content);
  return patchState(state, {
    path: String(document?.path ?? state.path),
    title: document?.name || state.title,
    content,
    savedContent,
    dirty: content !== savedContent,
    bom: Boolean(document?.bom),
    mtimeMs: Number.isFinite(Number(document?.mtimeMs))
      ? Number(document.mtimeMs)
      : state.mtimeMs,
    externalConflict: false,
    externalAcknowledged: false,
    externalDeleted: false,
    warnings: state.warnings.filter(
      (warning) => warning.kind !== 'external' && warning.kind !== 'deleted'
    )
  });
}

export function shouldPromptExternalOverwrite(state, saveAs = false) {
  return Boolean(
    !saveAs &&
      state?.path &&
      (state.externalConflict || state.externalAcknowledged)
  );
}

export function addWarning(state, warning) {
  const id = warning.id || warning.kind || `warning-${Date.now()}`;
  return patchState(state, {
    warnings: [
      ...state.warnings.filter((item) => item.id !== id),
      { ...warning, id }
    ]
  });
}

export function removeWarning(state, id) {
  return patchState(state, {
    warnings: state.warnings.filter((warning) => warning.id !== id)
  });
}

export function countCharacters(content) {
  return Array.from(String(content ?? '')).length;
}

export function countWords(content) {
  const text = String(content ?? '').trim();
  if (!text) return 0;

  const cjk = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) ?? [];
  const latin = text
    .replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, ' ')
    .match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];

  return cjk.length + latin.length;
}

export function getDocumentLabel(title, dirty) {
  const safeTitle = String(title || '未命名');
  return dirty ? `${safeTitle} •` : safeTitle;
}
