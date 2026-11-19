export function createPlainTextElement(tagName, value, className = '') {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = String(value ?? '');
  return element;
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

    open.append(createPlainTextElement('span', entry.name, 'recent-name'));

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
