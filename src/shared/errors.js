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
