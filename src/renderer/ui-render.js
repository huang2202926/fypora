export function createPlainTextElement(tagName, value, className = '') {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = String(value ?? '');
  return element;
}

export function getParentDirectory(filePath) {
  const value = String(filePath ?? '').replace(/[\\/]+$/, '');
  const separatorIndex = Math.max(
    value.lastIndexOf('\\'),
    value.lastIndexOf('/')
  );
  if (separatorIndex < 0) return '';
  if (separatorIndex === 0) return value.slice(0, 1);
  if (separatorIndex === 2 && /^[A-Za-z]:/.test(value)) {
    return value.slice(0, 3);
  }
  return value.slice(0, separatorIndex);
}

export function getCompactDirectory(filePath) {
  const parent = getParentDirectory(filePath);
  if (!parent) return '';
  const parts = parent.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return parent;
  return `…\\${parts.slice(-2).join('\\')}`;
}

export function renderRecentList(
  container,
  entries,
  {
    emptyText = '暂无最近文档',
    fileIconMarkup = '',
    removeIconMarkup = ''
  } = {}
) {
  container.replaceChildren();
  if (!entries.length) {
    container.append(createPlainTextElement('p', emptyText, 'recent-empty'));
    return;
  }

  entries.forEach((entry, index) => {
    const row = document.createElement('div');
    row.className = 'recent-item';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'recent-open';
    open.dataset.recentIndex = String(index);
    open.title = String(entry.path ?? '');

    if (fileIconMarkup) {
      const iconHost = document.createElement('span');
      iconHost.className = 'recent-file-icon';
      iconHost.setAttribute('aria-hidden', 'true');
      iconHost.innerHTML = fileIconMarkup;
      open.append(iconHost);
    }

    const meta = document.createElement('span');
    meta.className = 'recent-meta';
    meta.append(createPlainTextElement('span', entry.name, 'recent-name'));

    const parentDirectory = getParentDirectory(entry.path);
    if (parentDirectory) {
      const directory = createPlainTextElement(
        'span',
        getCompactDirectory(entry.path),
        'recent-dir'
      );
      directory.title = parentDirectory;
      meta.append(directory);
    }
    open.append(meta);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'recent-remove icon-button';
    remove.dataset.removeRecent = String(index);
    remove.setAttribute('aria-label', `从最近文档移除 ${String(entry.name)}`);
    remove.setAttribute('title', '从最近文档移除');
    if (removeIconMarkup) remove.innerHTML = removeIconMarkup;

    row.append(open, remove);
    container.append(row);
  });
}
