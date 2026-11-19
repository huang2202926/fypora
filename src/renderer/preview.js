import DOMPurify from 'dompurify';
import hljs from 'highlight.js';
import MarkdownIt from 'markdown-it';

const TASK_ITEM_PATTERN = /^\[([ xX])\]\s+/;

function addTaskListSupport(markdown) {
  const defaultListItemOpen =
    markdown.renderer.rules.list_item_open ||
    ((tokens, index, options, _env, renderer) =>
      renderer.renderToken(tokens, index, options));

  markdown.core.ruler.after('inline', 'inkstone-task-lists', (state) => {
    const { tokens } = state;

    tokens.forEach((token, index) => {
      if (token.type !== 'inline') {
        return;
      }

      const match = TASK_ITEM_PATTERN.exec(token.content);
      if (!match) {
        return;
      }

      let itemIndex = index - 1;
      while (itemIndex >= 0 && tokens[itemIndex].type !== 'list_item_open') {
        if (tokens[itemIndex].type === 'list_item_close') {
          return;
        }
        itemIndex -= 1;
      }

      if (itemIndex < 0) {
        return;
      }

      const itemToken = tokens[itemIndex];
      itemToken.attrJoin('class', 'task-list-item');
      itemToken.meta = {
        ...itemToken.meta,
        taskChecked: match[1].toLowerCase() === 'x'
      };

      token.content = token.content.slice(match[0].length);
      const firstChild = token.children?.[0];
      if (firstChild?.type === 'text') {
        firstChild.content = firstChild.content.slice(match[0].length);
      }
    });
  });

  markdown.renderer.rules.list_item_open = (tokens, index, options, env, renderer) => {
    const token = tokens[index];
    if (typeof token.meta?.taskChecked !== 'boolean') {
      return defaultListItemOpen(tokens, index, options, env, renderer);
    }

    const checked = token.meta.taskChecked;
    const label = checked ? '已完成' : '未完成';
    return `<li class="task-list-item"><input class="task-list-checkbox" type="checkbox" disabled aria-label="${label}"${
      checked ? ' checked' : ''
    }>`;
  };
}

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: false,
  highlight(code, language) {
    const highlighted =
      language && hljs.getLanguage(language)
        ? hljs.highlight(code, { language, ignoreIllegals: true }).value
        : hljs.highlightAuto(code).value;
    return `<pre class="hljs"><code>${highlighted}</code></pre>`;
  }
});

addTaskListSupport(markdown);

const defaultImageRenderer =
  markdown.renderer.rules.image ||
  ((tokens, index, options, _env, renderer) =>
    renderer.renderToken(tokens, index, options));

markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const sourceIndex = token.attrIndex('src');
  if (sourceIndex >= 0 && typeof env?.resolveImageSrc === 'function') {
    const originalSource = token.attrs[sourceIndex][1];
    token.attrs[sourceIndex][1] = String(env.resolveImageSrc(originalSource));
  }
  return defaultImageRenderer(tokens, index, options, env, renderer);
};

const purifier =
  typeof DOMPurify === 'function' ? DOMPurify(window) : DOMPurify;

const SANITIZE_OPTIONS = {
  ALLOW_DATA_ATTR: false,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  ALLOWED_URI_REGEXP:
    /^(?:(?:https?|mailto|tel|file):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/iu,
  FORBID_ATTR: ['style', 'onerror', 'onload'],
  FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed']
};

function removeUnsafeSourceMarkup(source) {
  let fenceMarker = null;

  return source
    .split(/(\r?\n)/u)
    .map((part) => {
      if (/^(\r?\n)?$/u.test(part)) {
        return part;
      }

      const fenceMatch = /^ {0,3}(`{3,}|~{3,})/u.exec(part);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (fenceMarker === null) {
          fenceMarker = { character: marker[0], length: marker.length };
        } else if (
          marker[0] === fenceMarker.character &&
          marker.length >= fenceMarker.length
        ) {
          fenceMarker = null;
        }
        return part;
      }

      if (fenceMarker !== null) {
        return part;
      }

      return part
        .replace(/<[^>]*>/gu, '')
        .replace(
          /(!?)\[([^\]]*)\]\(\s*(?:javascript|data|vbscript):[^)]*\)/giu,
          '$2'
        );
    })
    .join('');
}

export function renderMarkdown(source, options = {}) {
  const rendered = markdown.render(removeUnsafeSourceMarkup(String(source ?? '')), {
    resolveImageSrc: options.resolveImageSrc
  });
  return purifier.sanitize(rendered, SANITIZE_OPTIONS);
}
