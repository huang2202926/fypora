import { Buffer } from 'node:buffer';
import {
  access,
  mkdir,
  readFile,
  rename,
  stat,
  writeFile
} from 'node:fs/promises';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  normalize,
  resolve
} from 'node:path';
import { pathToFileURL } from 'node:url';

export const RECENT_FILE_LIMIT = 12;
export const MARKDOWN_EXTENSIONS = ['.md', '.markdown', '.txt'];
export const IMAGE_EXTENSIONS = [
  '.avif',
  '.bmp',
  '.gif',
  '.jpeg',
  '.jpg',
  '.png',
  '.svg',
  '.webp'
];
export const MARKDOWN_FILTERS = [
  { name: 'Markdown', extensions: ['md', 'markdown'] },
  { name: 'Text', extensions: ['txt'] }
];

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

function assertAbsolutePath(filePath) {
  if (typeof filePath !== 'string' || !isAbsolute(filePath)) {
    throw new TypeError('A valid absolute file path is required.');
  }
}

function hasAllowedExtension(filePath, extensions) {
  return extensions.includes(extname(filePath).toLowerCase());
}

export function isDocumentPath(filePath) {
  return (
    typeof filePath === 'string' &&
    isAbsolute(filePath) &&
    hasAllowedExtension(filePath, MARKDOWN_EXTENSIONS)
  );
}

export function isImagePath(filePath) {
  return (
    typeof filePath === 'string' &&
    isAbsolute(filePath) &&
    hasAllowedExtension(filePath, IMAGE_EXTENSIONS)
  );
}

function assertDocumentPath(filePath) {
  assertAbsolutePath(filePath);
  if (!hasAllowedExtension(filePath, MARKDOWN_EXTENSIONS)) {
    throw new Error('Only Markdown and plain-text documents can be accessed.');
  }
}

function assertImagePath(filePath) {
  assertAbsolutePath(filePath);
  if (!hasAllowedExtension(filePath, IMAGE_EXTENSIONS)) {
    throw new Error('Only supported local image files can be resolved.');
  }
}

function recentKey(filePath) {
  const normalized = normalize(filePath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export function decodeMarkdown(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buffer.includes(0)) {
    throw new Error('This file appears to be binary (contains NUL bytes).');
  }

  const bom = buffer.subarray(0, 3).equals(UTF8_BOM);
  const content = bom ? buffer.subarray(3) : buffer;

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    return { text, encoding: 'utf8', bom };
  } catch {
    throw new Error('This file is not valid UTF-8 text.');
  }
}

export function encodeMarkdown(text, { bom = false } = {}) {
  const body = Buffer.from(String(text ?? ''), 'utf8');
  return bom ? Buffer.concat([UTF8_BOM, body]) : body;
}

export function normalizeRecentFiles(entries, limit = RECENT_FILE_LIMIT) {
  if (!Array.isArray(entries)) {
    return [];
  }

  const safeLimit =
    Number.isInteger(limit) && limit > 0 ? limit : RECENT_FILE_LIMIT;
  const seen = new Set();

  return entries
    .filter(
      (entry) =>
        entry &&
        typeof entry.path === 'string' &&
        entry.path.trim() &&
        isDocumentPath(entry.path) &&
        Number.isFinite(Number(entry.openedAt))
    )
    .map((entry) => ({
      path: entry.path,
      name:
        typeof entry.name === 'string' && entry.name.trim()
          ? entry.name
          : basename(entry.path),
      openedAt: Number(entry.openedAt)
    }))
    .sort((left, right) => right.openedAt - left.openedAt)
    .filter((entry) => {
      const key = recentKey(entry.path);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .slice(0, safeLimit);
}

async function pathExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export class FileService {
  constructor({ userDataPath, dialog, getWindow = null, now = () => Date.now() }) {
    if (typeof userDataPath !== 'string' || !userDataPath) {
      throw new TypeError('userDataPath is required.');
    }
    if (!dialog) {
      throw new TypeError('An Electron dialog adapter is required.');
    }

    this.userDataPath = userDataPath;
    this.dialog = dialog;
    this.getWindow = getWindow;
    this.now = now;
    this.recentPath = join(userDataPath, 'recent-files.json');
  }

  async openDialog() {
    const options = {
      title: '打开 Markdown 文档',
      properties: ['openFile'],
      filters: MARKDOWN_FILTERS
    };
    const window = this.getWindow?.();
    const result = window
      ? await this.dialog.showOpenDialog(window, options)
      : await this.dialog.showOpenDialog(options);

    if (result.canceled || !result.filePaths?.[0]) {
      return null;
    }

    return this.openPath(result.filePaths[0]);
  }

  async readDocument(filePath) {
    assertDocumentPath(filePath);
    const buffer = await readFile(filePath);
    const decoded = decodeMarkdown(buffer);
    const info = await stat(filePath);

    return {
      path: filePath,
      name: basename(filePath),
      content: decoded.text,
      encoding: decoded.encoding,
      bom: decoded.bom,
      size: info.size,
      mtimeMs: info.mtimeMs
    };
  }

  async openPath(filePath) {
    const document = await this.readDocument(filePath);
    await this.touchRecent(filePath);
    return document;
  }

  async peekPath(filePath) {
    return this.readDocument(filePath);
  }

  async save({ path: filePath, content, bom = false } = {}) {
    assertDocumentPath(filePath);
    await writeFile(filePath, encodeMarkdown(content, { bom }));
    const info = await stat(filePath);
    await this.touchRecent(filePath);

    return {
      path: filePath,
      name: basename(filePath),
      content: String(content ?? ''),
      encoding: 'utf8',
      bom: Boolean(bom),
      size: info.size,
      mtimeMs: info.mtimeMs
    };
  }

  async saveAs({ content, defaultPath = '未命名.md', bom = false } = {}) {
    const options = {
      title: '保存 Markdown 文档',
      defaultPath:
        typeof defaultPath === 'string' && defaultPath.trim()
          ? defaultPath
          : '未命名.md',
      filters: MARKDOWN_FILTERS
    };
    const window = this.getWindow?.();
    const result = window
      ? await this.dialog.showSaveDialog(window, options)
      : await this.dialog.showSaveDialog(options);

    if (result.canceled || !result.filePath) {
      return null;
    }

    let targetPath = result.filePath;
    if (!extname(targetPath)) {
      targetPath += '.md';
    }

    return this.save({ path: targetPath, content, bom });
  }

  async readRawRecent() {
    try {
      const raw = await readFile(this.recentPath, 'utf8');
      return normalizeRecentFiles(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  async writeRecent(entries) {
    await mkdir(this.userDataPath, { recursive: true });
    const normalized = normalizeRecentFiles(entries);
    const temporaryPath = `${this.recentPath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, this.recentPath);
    return normalized;
  }

  async touchRecent(filePath) {
    assertDocumentPath(filePath);
    const existing = await this.readRawRecent();
    return this.writeRecent([
      {
        path: filePath,
        name: basename(filePath),
        openedAt: this.now()
      },
      ...existing
    ]);
  }

  async readRecent() {
    const entries = await this.readRawRecent();
    const existing = [];

    for (const entry of entries) {
      if (await pathExists(entry.path)) {
        existing.push(entry);
      }
    }

    if (existing.length !== entries.length) {
      await this.writeRecent(existing);
    }
    return existing;
  }

  async removeRecent(filePath) {
    assertDocumentPath(filePath);
    const key = recentKey(filePath);
    const entries = (await this.readRawRecent()).filter(
      (entry) => recentKey(entry.path) !== key
    );
    return this.writeRecent(entries);
  }

  async getInfo(filePath) {
    assertDocumentPath(filePath);
    try {
      const info = await stat(filePath);
      return {
        path: filePath,
        name: basename(filePath),
        size: info.size,
        mtimeMs: info.mtimeMs
      };
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  toFileUrl(filePath) {
    assertImagePath(filePath);
    return pathToFileURL(filePath).href;
  }

  resolveImage(documentPath, source) {
    const value = String(source ?? '').trim();
    if (!value) return '';
    if (/^(?:https?:|data:|file:)/iu.test(value)) return value;
    if (/^[a-z][a-z0-9+.-]*:/iu.test(value)) return '';
    if (!isDocumentPath(documentPath)) return '';

    const candidate = resolve(dirname(documentPath), value);
    assertImagePath(candidate);
    return pathToFileURL(candidate).href;
  }
}
