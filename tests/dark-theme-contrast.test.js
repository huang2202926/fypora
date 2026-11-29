import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function extractThemeBlock(css, selector) {
  const selectorIndex = css.indexOf(selector);
  if (selectorIndex < 0) throw new Error(`Missing selector: ${selector}`);
  const start = css.indexOf('{', selectorIndex);
  const end = css.indexOf('}', start);
  return css.slice(start + 1, end);
}

function readColor(block, variable) {
  const match = block.match(
    new RegExp(`--${variable}:\\s*(#[0-9a-f]{6})`, 'i')
  );
  if (!match) throw new Error(`Missing color variable: ${variable}`);
  return match[1];
}

function readAlias(block, alias) {
  const match = block.match(
    new RegExp(`--${alias}:\\s*var\\(--([a-z0-9-]+)\\)`, 'i')
  );
  return match?.[1];
}

function relativeLuminance(hex) {
  const channels = hex
    .slice(1)
    .match(/../g)
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) =>
      channel <= 0.03928
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4
    );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const foregroundLuminance = relativeLuminance(foreground);
  const backgroundLuminance = relativeLuminance(background);
  return (
    (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
    (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
  );
}

describe('dark theme readability', () => {
  const css = readFileSync('src/renderer/styles.css', 'utf8');
  const dark = extractThemeBlock(css, '.app-frame[data-theme="dark"]');
  const light = extractThemeBlock(css, ':root');

  it('remaps editor aliases that are inherited from the light root theme', () => {
    expect({
      text: readAlias(dark, 'fucktypora-text'),
      muted: readAlias(dark, 'fucktypora-muted'),
      accent: readAlias(dark, 'fucktypora-accent'),
      selection: readAlias(dark, 'fucktypora-selection'),
      border: readAlias(dark, 'fucktypora-border'),
      marker: readAlias(dark, 'fucktypora-editor-marker'),
      inlineCode: readAlias(dark, 'fucktypora-inline-code-bg'),
      code: readAlias(dark, 'fucktypora-code-bg')
    }).toEqual({
      text: 'text',
      muted: 'muted',
      accent: 'accent',
      selection: 'selection',
      border: 'border',
      marker: 'faint',
      inlineCode: 'inline-code',
      code: 'code'
    });
  });

  it.each([
    ['primary text', 'text', 'workspace', 7],
    ['secondary text', 'text-soft', 'sidebar', 4.5],
    ['muted text', 'muted', 'workspace', 4.5],
    ['fine print and markers', 'faint', 'raised', 4.5],
    ['recent-folder text', 'faint', 'sidebar', 4.5],
    ['accent text', 'accent', 'workspace', 4.5],
    ['link text', 'fucktypora-link', 'workspace', 4.5],
    ['focus ring', 'focus', 'workspace', 3]
  ])('%s meets WCAG AA contrast', (_label, foreground, background, minimum) => {
    expect(
      contrastRatio(readColor(dark, foreground), readColor(dark, background))
    ).toBeGreaterThanOrEqual(minimum);
  });

  // The instant preview's table theme reads these three tokens, so both palettes
  // have to define them or dark mode falls back to the light rgba() defaults.
  it.each([
    'fucktypora-table-row',
    'fucktypora-table-head',
    'fucktypora-table-edit-bg'
  ])('%s is defined in both palettes', (token) => {
    const declaration = new RegExp(`--${token}:\\s*[^;]+;`, 'u');
    expect(light).toMatch(declaration);
    expect(dark).toMatch(declaration);
  });
});

describe('light theme readability', () => {
  const css = readFileSync('src/renderer/styles.css', 'utf8');
  const light = extractThemeBlock(css, ':root');

  it.each([
    ['primary text', 'text', 'workspace', 7],
    ['secondary text', 'text-soft', 'sidebar', 4.5],
    ['muted text', 'muted', 'workspace', 4.5],
    ['fine print and markers', 'faint', 'raised', 4.5],
    ['recent-folder text', 'faint', 'sidebar', 4.5],
    ['accent text', 'accent', 'workspace', 4.5],
    ['link text', 'fucktypora-link', 'workspace', 4.5],
    ['focus ring', 'focus', 'workspace', 3]
  ])('%s meets WCAG AA contrast', (_label, foreground, background, minimum) => {
    expect(
      contrastRatio(readColor(light, foreground), readColor(light, background))
    ).toBeGreaterThanOrEqual(minimum);
  });

  it('keeps the warm chrome layers ordered from canvas to workspace', () => {
    const canvas = relativeLuminance(readColor(light, 'canvas'));
    const sidebar = relativeLuminance(readColor(light, 'sidebar'));
    const workspace = relativeLuminance(readColor(light, 'workspace'));
    expect(sidebar).toBeGreaterThan(canvas);
    expect(workspace).toBeGreaterThan(sidebar);
  });
});
