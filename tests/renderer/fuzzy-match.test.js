import { describe, expect, it } from 'vitest';
import { fuzzyScore, toPinyinInitials } from '../../src/renderer/fuzzy-match.js';

describe('fuzzy-match and pinyin initials', () => {
  it('converts Chinese labels to pinyin initials', () => {
    expect(toPinyinInitials('加粗')).toBe('jc');
    expect(toPinyinInitials('代码块')).toBe('dmk');
    expect(toPinyinInitials('切换浅色 / 深色主题')).toBe('qhqssszt');
  });

  it('ranks exact prefix higher than pinyin initials and subsequence', () => {
    expect(fuzzyScore('加粗', '加粗')).toBeGreaterThan(fuzzyScore('加粗', 'jc'));
    expect(fuzzyScore('加粗', 'jc')).toBeGreaterThan(0);
    expect(fuzzyScore('代码块', 'dmk')).toBeGreaterThan(0);
    expect(fuzzyScore('保存文档', 'bc')).toBeGreaterThan(0);
    expect(fuzzyScore('Export PDF', 'epdf')).toBeGreaterThan(0);
    expect(fuzzyScore('加粗', 'xyz')).toBe(0);
  });
});
