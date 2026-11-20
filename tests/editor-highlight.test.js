import { describe, expect, it } from 'vitest';
import { editorHighlightRules } from '../src/renderer/editor-highlight.js';

describe('editor syntax colors', () => {
  it('uses theme variables instead of light-only literal colors', () => {
    const colors = editorHighlightRules
      .map((rule) => rule.color)
      .filter(Boolean);

    expect(colors.length).toBeGreaterThan(6);
    expect(colors.every((color) => color.startsWith('var(--'))).toBe(true);
  });

  it('covers headings, links, markers, code and normal prose', () => {
    const labels = editorHighlightRules.map((rule) => rule.label);

    expect(labels).toEqual(
      expect.arrayContaining([
        'heading',
        'link',
        'marker',
        'monospace',
        'code-keyword',
        'code-string',
        'prose'
      ])
    );
  });
});
