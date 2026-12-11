import { describe, expect, it } from 'vitest';
import { FILE_TOO_LARGE_MARKER } from '../src/shared/errors.js';
import { formatOpenError, formatSaveError } from '../src/shared/errors.js';

describe('shared error formatting', () => {
  it('formats open errors by error marker, code, and message', () => {
    expect(
      formatOpenError(
        new Error(
          `Error invoking remote method 'file:open': Error: ${FILE_TOO_LARGE_MARKER}: 文件约 15.0 MB，超过 10 MB 的打开上限。`
        )
      )
    ).toBe('文件约 15.0 MB，超过 10 MB 的打开上限。');

    expect(
      formatOpenError(new Error('Only Markdown and plain-text documents can be accessed.'))
    ).toBe('仅支持打开 .md、.markdown 和 .txt 文件');

    const enoent = Object.assign(new Error('ENOENT: no such file or directory'), {
      code: 'ENOENT'
    });
    expect(formatOpenError(enoent)).toBe('找不到该文件，可能已被移动或删除');

    expect(
      formatOpenError(new Error("Error invoking remote method 'file:open-path': Error: EACCES: permission denied"))
    ).toBe('没有权限读取该文件');

    expect(formatOpenError(new Error('EBUSY: resource busy or locked'))).toBe(
      '文件正被其他程序占用，请稍后重试'
    );

    expect(
      formatOpenError(new Error('This file appears to be binary (contains NUL bytes).'))
    ).toBe('该文件是二进制文件，无法作为 Markdown 打开');

    expect(formatOpenError(new Error('This file is not valid UTF-8 text.'))).toBe(
      '无法识别该文件的字符编码'
    );

    expect(formatOpenError(new Error('something unexpected'))).toBe(
      '打开文件失败，请确认文件可读'
    );
  });

  it('formats save errors by filesystem error code', () => {
    expect(formatSaveError(Object.assign(new Error('denied'), { code: 'EPERM' }))).toBe(
      '没有写入权限，请尝试另存到其他位置'
    );
    expect(formatSaveError(new Error('EBUSY: file locked'))).toBe(
      '文件正被其他程序占用，请稍后重试'
    );
    expect(formatSaveError(new Error('ENOSPC: no space left on device'))).toBe(
      '磁盘空间不足，无法保存文件'
    );
    expect(formatSaveError(new Error('EROFS: read-only file system'))).toBe(
      '目标位置为只读，无法保存文件'
    );
    expect(formatSaveError(new Error('ENOENT: no such directory'))).toBe(
      '目标目录不存在，请尝试使用“另存为”'
    );
    expect(formatSaveError(new Error('unknown failure'))).toBe(
      '保存失败，请检查文件状态或权限'
    );
  });
});
