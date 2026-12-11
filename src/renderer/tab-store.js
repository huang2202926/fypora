function normalizePathKey(filePath) {
  return String(filePath ?? '').trim().toLowerCase();
}

export function createTab(
  state,
  { id, recoveryId, scrollTop = 0, selectionAnchor = 0 } = {}
) {
  return {
    id: id || `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    state,
    recoveryId: recoveryId || '',
    scrollTop: Number(scrollTop) || 0,
    selectionAnchor: Number(selectionAnchor) || 0
  };
}

export function findTabByPath(tabs, filePath) {
  const key = normalizePathKey(filePath);
  if (!key || !Array.isArray(tabs)) return null;
  return tabs.find((tab) => normalizePathKey(tab?.state?.path) === key) ?? null;
}

export function isDisposableUntitledTab(tab) {
  return Boolean(
    tab &&
      !tab.state?.path &&
      !tab.state?.dirty &&
      !String(tab.state?.content ?? '')
  );
}

export function hasDirtyTabs(tabs) {
  return Array.isArray(tabs) && tabs.some((tab) => Boolean(tab?.state?.dirty));
}

export function getNextActiveTabId(tabs, closingId) {
  if (!Array.isArray(tabs) || tabs.length <= 1) return null;
  const index = tabs.findIndex((tab) => tab.id === closingId);
  if (index < 0) return tabs[0]?.id ?? null;
  if (index + 1 < tabs.length) return tabs[index + 1].id;
  return tabs[index - 1]?.id ?? null;
}
