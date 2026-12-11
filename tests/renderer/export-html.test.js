import { describe, expect, it } from 'vitest';
import { buildExportHtml } from '../../src/renderer/export-html.js';

describe('export-html builder', () => {
  it('applies user font, size, and measure and includes dark-mode styles', () => {
    const html = buildExportHtml({
      title: '测试 <文档>',
      body: '<p>正文</p><pre><code>const x = 1;</code></pre>',
      fontStack: '"Segoe UI", sans-serif',
      fontSize: 18,
      measure: 920
    });

    expect(html).toContain('<title>测试 &lt;文档&gt;</title>');
    expect(html).toContain('max-width:920px');
    expect(html).toContain('18px/1.75 "Segoe UI", sans-serif');
    expect(html).toContain('@media (prefers-color-scheme:dark)');
    expect(html).toContain('.hljs-keyword');
    expect(html).toContain('<p>正文</p>');
  });
});
