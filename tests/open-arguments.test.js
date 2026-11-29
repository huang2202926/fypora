import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { extractDocumentArgument } from '../src/main/open-arguments.js';

describe('open document arguments', () => {
  it('finds the requested Markdown file in packaged and development arguments', () => {
    expect(
      extractDocumentArgument([
      'C:\\Apps\\FuckTypora.exe',
        'D:\\写作\\笔记.md'
      ])
    ).toBe('D:\\写作\\笔记.md');

    expect(
      extractDocumentArgument([
        'C:\\Program Files\\nodejs\\node.exe',
        'E:\\ftypora',
        'README.md'
      ])
    ).toBe('E:\\ftypora\\README.md');
  });

  it('ignores switches and unsupported files', () => {
    expect(
      extractDocumentArgument([
      'FuckTypora.exe',
        '--user-data-dir=C:\\temp',
        'photo.png',
        'notes.txt'
      ])
    ).toBe(resolve('notes.txt'));
  });

  it('returns null when no supported document was requested', () => {
    expect(extractDocumentArgument(['FuckTypora.exe'])).toBeNull();
    expect(extractDocumentArgument(['FuckTypora.exe', '--enable-logging'])).toBeNull();
  });
});
