import DOMPurify from 'dompurify';
import hljs from 'highlight.js';
import MarkdownIt from 'markdown-it';

const TASK_ITEM_PATTERN = /^\[([ xX])\]\s+/;

function addTaskListSupport(markdown) {
  const defaultListItemOpen =
    markdown.renderer.rules.list_item_open ||
    ((tokens, index, options, _env, renderer) =>
      renderer.renderToken(tokens, index, options));

  markdown.core.ruler.after('inline', 'fucktypora-task-lists', (state) => {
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

const defaultFenceRenderer =
  markdown.renderer.rules.fence ||
  ((tokens, index, options, _env, renderer) =>
    renderer.renderToken(tokens, index, options));

// The default fence rule hands back whatever highlight() produced as soon as it
// opens a <pre>, skipping renderAttrs() and dropping token attributes such as
// the line anchor. Re-attach the attributes that did not make it into the tag.
markdown.renderer.rules.fence = (tokens, index, options, env, renderer) => {
  const html = defaultFenceRenderer(tokens, index, options, env, renderer);
  const openTag = /^<pre\b[^>]*>/u.exec(html);
  if (!openTag) {
    return html;
  }

  const rendered = new Set(
    [...openTag[0].matchAll(/\s([a-z_:][-a-z0-9_.:]*)\s*=/giu)].map((match) =>
      match[1].toLowerCase()
    )
  );
  const pending = (tokens[index].attrs ?? []).filter(
    ([name]) => !rendered.has(name.toLowerCase())
  );
  const attrs = renderer.renderAttrs({ attrs: pending });
  if (!attrs) {
    return html;
  }

  const closingBracket = openTag.index + openTag[0].length - 1;
  return html.slice(0, closingBracket) + attrs + html.slice(closingBracket);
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

const TEXT_ALIGN_PATTERN = /^text-align:\s*(left|center|right)\s*$/iu;

// Column alignment reaches markdown-it as an inline style attribute, which the
// sanitizer forbids. Carry it as data-align instead and let styles.css map it
// back onto the cells.
function decorateTableAlignment(tokens) {
  for (const token of tokens) {
    if (token.type !== 'th_open' && token.type !== 'td_open') {
      continue;
    }

    const styleIndex = token.attrIndex('style');
    if (styleIndex < 0) {
      continue;
    }

    const [, value] = token.attrs.splice(styleIndex, 1)[0];
    const align = TEXT_ALIGN_PATTERN.exec(String(value));
    if (align) {
      token.attrSet('data-align', align[1].toLowerCase());
    }
  }
}

// Every top-level block carries data-line = "<1-based source line>" so the two
// split panes can scroll by line.
function addLineAnchors(tokens) {
  for (const token of tokens) {
    if (token.level !== 0 || !token.block || !token.map) {
      continue;
    }
    const isTopLevelBlock =
      token.type.endsWith('_open') ||
      token.type === 'fence' ||
      token.type === 'code_block' ||
      token.type === 'hr' ||
      token.type === 'html_block';
    if (isTopLevelBlock) {
      token.attrSet('data-line', String(token.map[0] + 1));
    }
  }
}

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
  const html = removeUnsafeSourceMarkup(String(source ?? ''));
  const env = { resolveImageSrc: options.resolveImageSrc };
  const tokens = markdown.parse(html, env);

  // data-line and data-align exist to drive the split preview (scroll sync and
  // column alignment); the exported HTML stays free of these markers.
  const allowedAttributes = [];
  if (options.lineAnchors) {
    decorateTableAlignment(tokens);
    addLineAnchors(tokens);
    allowedAttributes.push('data-line', 'data-align');
  }

  return purifier.sanitize(
    markdown.renderer.render(tokens, markdown.options, env),
    { ...SANITIZE_OPTIONS, ADD_ATTR: allowedAttributes }
  );
}
