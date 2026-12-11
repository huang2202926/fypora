export const STALE_FILE_MARKER = 'FT_STALE_FILE';
export const FILE_TOO_LARGE_MARKER = 'FT_FILE_TOO_LARGE';

export function errorMessage(error) {
  return String(error?.message ?? error ?? '');
}

export function isStaleFileError(error) {
  return errorMessage(error).includes(STALE_FILE_MARKER);
}

export function isFileTooLargeError(error) {
  return errorMessage(error).includes(FILE_TOO_LARGE_MARKER);
}

export function stripErrorMarker(error) {
  return errorMessage(error)
    .replace(/^Error invoking remote method '[^']+': Error:\s*/u, '')
    .replace(/^(?:FT_[A-Z_]+):\s*/u, '')
    .trim();
}

function errorCode(error) {
  if (typeof error?.code === 'string' && error.code) {
    return error.code.toUpperCase();
  }
  const matched = errorMessage(error).match(
    /\b(ENOENT|EACCES|EPERM|EBUSY|ENOSPC|EROFS|EISDIR)\b/u
  );
  return matched ? matched[1] : '';
}

export function formatOpenError(error) {
  if (isFileTooLargeError(error)) {
    return stripErrorMarker(error);
  }
  const msg = errorMessage(error);
  const code = errorCode(error);

  if (/Only Markdown and plain-text documents/iu.test(msg)) {
    return '仅支持打开 .md、.markdown 和 .txt 文件';
  }
  if (code === 'ENOENT') {
    return '找不到该文件，可能已被移动或删除';
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return '没有权限读取该文件';
  }
  if (code === 'EBUSY') {
    return '文件正被其他程序占用，请稍后重试';
  }
  if (code === 'EISDIR') {
    return '选中的是文件夹，请选择具体的 Markdown 文件';
  }
  if (/binary|NUL bytes/iu.test(msg)) {
    return '该文件是二进制文件，无法作为 Markdown 打开';
  }
  if (/not valid UTF-8/iu.test(msg)) {
    return '无法识别该文件的字符编码';
  }
  return '打开文件失败，请确认文件可读';
}

export function formatSaveError(error) {
  const code = errorCode(error);
  if (code === 'EACCES' || code === 'EPERM') {
    return '没有写入权限，请尝试另存到其他位置';
  }
  if (code === 'EBUSY') {
    return '文件正被其他程序占用，请稍后重试';
  }
  if (code === 'ENOSPC') {
    return '磁盘空间不足，无法保存文件';
  }
  if (code === 'EROFS') {
    return '目标位置为只读，无法保存文件';
  }
  if (code === 'ENOENT') {
    return '目标目录不存在，请尝试使用“另存为”';
  }
  return '保存失败，请检查文件状态或权限';
}
