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
});
