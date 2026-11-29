import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const MAX_RECOVERY_BYTES = 5 * 1024 * 1024;
export const MAX_RECOVERY_ENTRIES = 50;
export const MAX_RECOVERY_AGE_MS = 30 * 24 * 60 * 60 * 1000;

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
  if (Buffer.byteLength(entry.content, 'utf8') > MAX_RECOVERY_BYTES) {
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
    if (
      entry &&
      typeof entry.content === 'string' &&
      Buffer.byteLength(entry.content, 'utf8') > MAX_RECOVERY_BYTES
    ) {
      throw new RangeError('The recovery draft is larger than 5 MB.');
    }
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
    const cutoff = Date.now() - MAX_RECOVERY_AGE_MS;
    const expired = [];
    const damaged = [];

    for (const name of names.filter((item) => item.endsWith('.json'))) {
      try {
        const raw = await readFile(join(this.directory, name), 'utf8');
        const normalized = normalizeEntry(JSON.parse(raw));
        if (!normalized) {
          damaged.push(name);
        } else if (normalized.updatedAt < cutoff) {
          expired.push(name);
        } else {
          entries.push(normalized);
        }
      } catch {
        // A damaged draft must not prevent other recoverable drafts from loading.
        damaged.push(name);
      }
    }

    const sorted = entries.sort(
      (left, right) => right.updatedAt - left.updatedAt
    );
    const stale = sorted.splice(MAX_RECOVERY_ENTRIES);

    await Promise.all(
      [...expired, ...stale.map((entry) => `${entry.id}.json`), ...damaged]
        .filter((name) => name.endsWith('.json'))
        .map((name) =>
          rm(join(this.directory, name), { force: true }).catch(() => {})
        )
    );

    return sorted;
  }

  async clear(id) {
    const safeId = sanitizeId(id);
    if (!safeId) {
      return;
    }
    await rm(join(this.directory, `${safeId}.json`), { force: true });
  }
}
