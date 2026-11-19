import { describe, expect, it } from 'vitest';
import {
  buildHeadingId,
  extractHeadings,
  resolveHeadingAtLine
} from '../../src/renderer/outline.js';

describe('extractHeadings', () => {
  it('extracts ATX headings and disambiguates duplicates', () => {
    const headings = extractHeadings('# 标题\n正文\n## 小节\n# 标题');

    expect(headings.map(({ level, text, line }) => ({ level, text, line }))).toEqual([
      { level: 1, text: '标题', line: 1 },
      { level: 2, text: '小节', line: 3 },
      { level: 1, text: '标题', line: 4 }
    ]);
    expect(headings[0].id).not.toBe(headings[2].id);
    expect(headings[2].id).toBe('标题-2');
  });

  it('ignores headings inside fenced code blocks', () => {
    const headings = extractHeadings('# 真标题\n```md\n# 示例\n```\n## 也保留');

    expect(headings.map(({ text }) => text)).toEqual(['真标题', '也保留']);
  });

  it('strips inline Markdown from heading labels', () => {
    const [heading] = extractHeadings('## **粗体** 与 [链接](https://example.com)');

    expect(heading.text).toBe('粗体 与 链接');
  });
});

describe('buildHeadingId', () => {
  it('creates URL-safe duplicate suffixes', () => {
    expect(buildHeadingId('Hello, 世界!')).toBe('hello-世界');
    expect(buildHeadingId('Hello, 世界!', 1)).toBe('hello-世界-2');
    expect(buildHeadingId('***')).toBe('section');
  });
});

describe('resolveHeadingAtLine', () => {
  it('returns the most recent heading at or above a line', () => {
    const headings = extractHeadings('# A\n## B\n正文');

    expect(resolveHeadingAtLine(headings, 3)?.text).toBe('B');
    expect(resolveHeadingAtLine(headings, 1)?.text).toBe('A');
    expect(resolveHeadingAtLine(headings, 0)).toBeNull();
  });
});
