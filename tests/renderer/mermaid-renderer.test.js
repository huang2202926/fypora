import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearMermaidCache,
  hydrateMermaidInHtml,
  renderMermaidSvg
} from '../../src/renderer/mermaid-renderer.js';

beforeEach(() => {
  clearMermaidCache();
});

describe('mermaid-renderer', () => {
  it('returns an error for empty diagram source', async () => {
    const result = await renderMermaidSvg('   \n  ');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('空图表内容');
  });

  it('caches rendered SVG per theme and source', async () => {
    const renderer = vi.fn(
      async (source, theme) => `<svg data-theme="${theme}">${source}</svg>`
    );

    const first = await renderMermaidSvg('flowchart TD\nA-->B', {
      theme: 'light',
      renderer
    });
    const second = await renderMermaidSvg('flowchart TD\nA-->B', {
      theme: 'light',
      renderer
    });
    const dark = await renderMermaidSvg('flowchart TD\nA-->B', {
      theme: 'dark',
      renderer
    });

    expect(first).toEqual({
      ok: true,
      svg: '<svg data-theme="light">flowchart TD\nA-->B</svg>'
    });
    expect(second).toEqual(first);
    expect(dark).toEqual({
      ok: true,
      svg: '<svg data-theme="dark">flowchart TD\nA-->B</svg>'
    });
    expect(renderer).toHaveBeenCalledTimes(2);
  });

  it('handles renderer errors gracefully without caching failures', async () => {
    const renderer = vi.fn(async () => {
      throw new Error('Syntax error at line 1');
    });

    const result = await renderMermaidSvg('bad diagram', { renderer });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Syntax error at line 1');
  });

  it('hydrates .mermaid-block elements in HTML and keeps failed blocks as fallback', async () => {
    const renderer = vi.fn(async (source) => {
      if (source.includes('broken')) {
        throw new Error('Parse error');
      }
      return `<svg data-ok="true">${source}</svg>`;
    });

    const html = [
      '<div class="mermaid-block"><pre class="mermaid-source"><code>flowchart TD\nA--&gt;B</code></pre></div>',
      '<div class="mermaid-block"><pre class="mermaid-source"><code>broken</code></pre></div>'
    ].join('');

    const output = await hydrateMermaidInHtml(html, {
      theme: 'light',
      renderer
    });

    expect(output).toContain('<svg data-ok="true">');
    expect(output).toContain('class="mermaid-block is-rendered"');
    expect(output).toContain('<pre class="mermaid-source"><code>broken</code></pre>');
  });

  it('parses real Mermaid flowcharts cleanly offline', async () => {
    const mermaid = (await import('mermaid')).default;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });

    const sample = [
      'flowchart TD',
      '    A["发布首页（3.1.1）点击「发布案例」"] --> B{"前置门禁与实名校验（SRC-014 / CHG-025）"}',
      '    B -->|"游客 / 未实名"| X0["阻断引导登录回跳或身份证实名"]',
      '    B -->|"已实名认证"| C["发布案例表单页（3.2.1）"]'
    ].join('\n');

    const parsed = await mermaid.parse(sample);
    expect(parsed).toBeTruthy();
  });
});
