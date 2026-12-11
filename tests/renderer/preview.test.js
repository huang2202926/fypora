import { describe, expect, it, vi } from 'vitest';
import hljs from 'highlight.js';
import { renderMarkdown } from '../../src/renderer/preview.js';

describe('renderMarkdown', () => {

  it('blocks remote images in the preview but keeps them in exported HTML', () => {
    const preview = renderMarkdown('![远程](https://example.com/a.png)', {
      lineAnchors: true,
      blockRemoteImages: true
    });

    expect(preview).toContain('data-remote-src="https://example.com/a.png"');
    expect(preview).toContain('remote-image-placeholder');
    expect(preview).not.toMatch(/(?<![\w-])src="https:\/\/example\.com\/a\.png"/);

    const exported = renderMarkdown('![远程](https://example.com/a.png)');
    expect(exported).toContain('src="https://example.com/a.png"');
  });


  it('keeps angle-bracket autolinks instead of stripping them', () => {
    const html = renderMarkdown(
      'See <https://example.com/a?b=1> and <someone@example.com>.'
    );

    expect(html).toContain('href="https://example.com/a?b=1"');
    expect(html).toContain('mailto:someone@example.com');
    expect(html).toContain('https://example.com/a?b=1');
  });

  it('still escapes raw HTML and drops dangerous link protocols', () => {
    const html = renderMarkdown(
      '<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))'
    );

    expect(html).not.toContain('<img');
    expect(html).not.toContain('onerror=');
    expect(html).not.toContain('javascript:');
  });

  it('renders common Markdown and task lists', () => {
    const html = renderMarkdown('# 标题\n\n- [x] 完成\n- [ ] 未完成\n\n| A | B |\n|---|---|\n| 1 | 2 |');

    expect(html).toMatch(/<h1\b[^>]*>标题<\/h1>/u);
    expect(html).toContain('task-list-item');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('aria-label="已完成"');
    expect(html).toContain('<table>');
  });

  it('marks top-level blocks with their source line when asked', () => {
    const html = renderMarkdown('# 标题\n\n段落\n\n- 一\n- 二\n\n结束', {
      lineAnchors: true
    });

    expect(html).toMatch(/<h1\b[^>]*\bdata-line="1"/u);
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

  it('keeps interactive task lines in the preview but not in exported HTML', () => {
    const preview = renderMarkdown('- [ ] 任务', { lineAnchors: true });
    const host = document.createElement('div');
    host.innerHTML = preview;
    const checkbox = host.querySelector('input.task-list-checkbox');

    expect(checkbox).not.toBeNull();
    expect(checkbox.dataset.taskLine).toBe('1');
    expect(checkbox.hasAttribute('disabled')).toBe(false);

    const exported = renderMarkdown('- [ ] 任务');
    expect(exported).toContain('disabled');
    expect(exported).not.toContain('data-task-line');
    expect(exported).not.toContain('data-line');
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

  it('adds unique ids to repeated headings', () => {
    const html = renderMarkdown('# 标题 一\n## 标题 一');
    const host = document.createElement('div');
    host.innerHTML = html;

    expect([...host.querySelectorAll('h1, h2')].map((node) => node.id)).toEqual([
      '标题-一',
      '标题-一-1'
    ]);
  });

  it('slugifies Chinese, English and punctuation from rendered heading text', () => {
    const html = renderMarkdown('# Hello, World! 你好：世界\n\n## **粗体** 和 `代码`');
    const host = document.createElement('div');
    host.innerHTML = html;

    expect([...host.querySelectorAll('h1, h2')].map((node) => node.id)).toEqual([
      'hello-world-你好世界',
      '粗体-和-代码'
    ]);
  });

  it('keeps heading ids in exported HTML and alongside line anchors', () => {
    const exported = renderMarkdown('# 导出 标题');
    expect(exported).toContain('id="导出-标题"');
    expect(exported).not.toContain('data-line');

    const anchored = renderMarkdown('# 行 锚点', { lineAnchors: true });
    expect(anchored).toMatch(/<h1\b[^>]*\bid="行-锚点"/u);
    expect(anchored).toMatch(/<h1\b[^>]*\bdata-line="1"/u);
  });

  it('escapes code instead of guessing an unknown language', () => {
    const spy = vi.spyOn(hljs, 'highlightAuto');
    try {
      const html = renderMarkdown('```未知语言\n<script>alert(1)</script> & <b>\n```');

      expect(spy).not.toHaveBeenCalled();
      expect(html).toContain('<pre class="hljs"><code>');
      expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;');
      expect(html).not.toContain('<script>');
    } finally {
      spy.mockRestore();
    }
  });

  it('does not auto-detect bare code fences', () => {
    const spy = vi.spyOn(hljs, 'highlightAuto');
    try {
      const html = renderMarkdown('```\nplain <tag> & text\n```');

      expect(spy).not.toHaveBeenCalled();
      expect(html).toContain('plain &lt;tag&gt; &amp; text');
    } finally {
      spy.mockRestore();
    }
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

  it('renders mermaid code fences as .mermaid-block placeholders with line anchors and escaped source', () => {
    const md = [
      '# 流程',
      '',
      '```mermaid',
      'flowchart TD',
      '    A["开始<script>"] --> B["结束"]',
      '```'
    ].join('\n');

    const host = document.createElement('div');
    host.innerHTML = renderMarkdown(md, { lineAnchors: true });

    const block = host.querySelector('.mermaid-block');
    expect(block).not.toBeNull();
    expect(block.dataset.line).toBe('3');
    expect(block.querySelector('.mermaid-source code')?.textContent?.trim()).toBe(
      'flowchart TD\n    A["开始<script>"] --> B["结束"]'
    );
    expect(host.querySelector('script')).toBeNull();
  });
});
