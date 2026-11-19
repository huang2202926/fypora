import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SAFE_ID = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(value) {
  return String(value ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function normalizeEntry(entry) {
  if (
    !entry ||
    typeof entry !== 'object' ||
    typeof entry.content !== 'string' ||
    !Number.isFinite(Number(entry.updatedAt))
  ) {
    return null;
  }

  const id = sanitizeId(entry.id);
  if (!id || !SAFE_ID.test(id)) {
    return null;
  }

  return {
    id,
    title:
      typeof entry.title === 'string' && entry.title
        ? entry.title
        : '未命名',
    path: typeof entry.path === 'string' ? entry.path : '',
    content: entry.content,
    updatedAt: Number(entry.updatedAt)
  };
}

export class RecoveryService {
  constructor(directory) {
    if (typeof directory !== 'string' || !directory) {
      throw new TypeError('A recovery directory is required.');
    }
    this.directory = directory;
  }

  async write(entry) {
    const normalized = normalizeEntry(entry);
    if (!normalized) {
      throw new TypeError('A valid recovery id, content and timestamp are required.');
    }

    await mkdir(this.directory, { recursive: true });
    const targetPath = join(this.directory, `${normalized.id}.json`);
    const temporaryPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(
      temporaryPath,
      `${JSON.stringify(normalized, null, 2)}\n`,
      'utf8'
    );
    await rename(temporaryPath, targetPath);
    return normalized;
  }

  async list() {
    let names;
    try {
      names = await readdir(this.directory);
    } catch {
      return [];
    }

    const entries = [];
    for (const name of names.filter((item) => item.endsWith('.json'))) {
      try {
        const raw = await readFile(join(this.directory, name), 'utf8');
        const normalized = normalizeEntry(JSON.parse(raw));
        if (normalized) {
          entries.push(normalized);
        }
      } catch {
        // A damaged draft must not prevent other recoverable drafts from loading.
      }
    }

    return entries.sort((left, right) => right.updatedAt - left.updatedAt);
  }

  async clear(id) {
    const safeId = sanitizeId(id);
    if (!safeId) {
      return;
    }
    await rm(join(this.directory, `${safeId}.json`), { force: true });
  }
}
