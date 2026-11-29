import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../src/renderer/preview.js';

describe('renderMarkdown', () => {
  it('renders common Markdown and task lists', () => {
    const html = renderMarkdown('# 标题\n\n- [x] 完成\n- [ ] 未完成\n\n| A | B |\n|---|---|\n| 1 | 2 |');

    expect(html).toContain('<h1>标题</h1>');
    expect(html).toContain('task-list-item');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('aria-label="已完成"');
    expect(html).toContain('<table>');
  });

  it('marks top-level blocks with their source line when asked', () => {
    const html = renderMarkdown('# 标题\n\n段落\n\n- 一\n- 二\n\n结束', {
      lineAnchors: true
    });

    expect(html).toContain('<h1 data-line="1">');
    expect(html).toContain('<p data-line="3">');
    expect(html).toContain('<ul data-line="5">');
    expect(html).toContain('<p data-line="8">');
    // Only block elements carry the anchor, and nothing inside them does.
    expect(html).not.toMatch(/<li data-line=/u);
  });

  it('keeps exported HTML free of line anchors', () => {
    expect(renderMarkdown('# 标题\n\n段落')).not.toContain('data-line');
  });

  it('marks fenced code blocks with their source line', () => {
    const html = renderMarkdown('# 标题\n\n```js\nconst answer = 42;\n```\n\n结束', {
      lineAnchors: true
    });

    expect(html).toMatch(/<pre\b[^>]*\bclass="hljs"/u);
    expect(html).toMatch(/<pre\b[^>]*\bdata-line="3"/u);
    expect(html).toContain('<p data-line="7">');
  });

  it('keeps table column alignment without inline styles', () => {
    const html = renderMarkdown(
      '| L | C | R | N |\n|:--|:--:|--:|---|\n| 1 | 2 | 3 | 4 |',
      { lineAnchors: true }
    );

    expect(html).toMatch(/<th\b[^>]*\bdata-align="center"/u);
    expect(html).toMatch(/<th\b[^>]*\bdata-align="right"/u);
    expect(html).toMatch(/<td\b[^>]*\bdata-align="right"/u);
    expect(html).not.toContain('style=');
  });

  it('anchors bare fences and leaves nested blocks unanchored', () => {
    const html = renderMarkdown(
      '> 引用\n>\n> ```js\n> const a = 1;\n> ```\n\n```\nplain\n```\n\n结束',
      { lineAnchors: true }
    );

    expect(html).toContain('<blockquote data-line="1">');
    expect(html).toMatch(/<pre class="hljs" data-line="7">/u);
    // The fence nested in the blockquote belongs to the blockquote's line span.
    expect(html.match(/data-line=/gu)).toHaveLength(3);
  });

  it('keeps preview-only data attributes out of exported HTML', () => {
    const source =
      '# 标题\n\n| A | B |\n|:--|--:|\n| 1 | 2 |\n\n```js\nconst answer = 42;\n```';
    const html = renderMarkdown(source);

    expect(html).not.toContain('data-line');
    expect(html).not.toContain('data-align');
    expect(html).not.toContain('style=');
  });

  it('removes scripts, event handlers and javascript links', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>'
    );

    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('javascript:');
  });

  it('renders fenced code with syntax highlighting classes', () => {
    const html = renderMarkdown('```js\nconst answer = 42;\n```\n');

    expect(html).toContain('<pre class="hljs">');
    expect(html).toContain('hljs-keyword');
  });

  it('resolves image sources without changing other Markdown', () => {
    const html = renderMarkdown('![图](images/photo.png)\n\n普通文字', {
      resolveImageSrc: (src) => `file:///C:/notes/${src}`
    });

    expect(html).toContain('src="file:///C:/notes/images/photo.png"');
    expect(html).toContain('普通文字');
  });

  it('anchors every top-level block of a mixed document', () => {
    const source = [
      '# 标题',              // 1
      '',                    // 2
      '一段文字。',          // 3
      '',                    // 4
      '| A | B | C |',       // 5
      '|---|:--:|--:|',      // 6
      '| 1 | 2 | 3 |',       // 7
      '',                    // 8
      '```js',               // 9
      'const answer = 42;',  // 10
      '```',                 // 11
      '',                    // 12
      '    indented code',   // 13
      '',                    // 14
      '> 引用',              // 15
      '',                    // 16
      '- 一',                // 17
      '',                    // 18
      '---',                 // 19
      '',                    // 20
      '结束'                 // 21
    ].join('\n');

    const host = document.createElement('div');
    host.innerHTML = renderMarkdown(source, { lineAnchors: true });

    expect(
      [...host.children].map(
        (node) => `${node.tagName}:${node.dataset.line ?? '-'}`
      )
    ).toEqual([
      'H1:1',
      'P:3',
      'TABLE:5',
      'PRE:9',
      'PRE:13',
      'BLOCKQUOTE:15',
      'UL:17',
      'HR:19',
      'P:21'
    ]);
    expect(host.querySelector('thead th:nth-child(2)').dataset.align).toBe('center');
    expect(host.querySelector('tbody td:nth-child(3)').dataset.align).toBe('right');
  });
});
