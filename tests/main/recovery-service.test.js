import {
  access,
  mkdtemp,
  readdir,
  rm,
  writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MAX_RECOVERY_BYTES,
  MAX_RECOVERY_ENTRIES,
  RecoveryService
} from '../../src/main/recovery-service.js';

const directories = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  );
});

async function createDirectory() {
  const directory = await mkdtemp(join(tmpdir(), 'fucktypora-recovery-'));
  directories.push(directory);
  return directory;
}

describe('RecoveryService', () => {
  it('writes, lists and clears a recovery entry', async () => {
    const directory = await createDirectory();
    const service = new RecoveryService(directory);
    const now = Date.now();

    await service.write({
      id: 'draft-1',
      title: '草稿',
      path: '',
      content: '# 未保存',
      updatedAt: now
    });

    expect(await service.list()).toEqual([
      {
        id: 'draft-1',
        title: '草稿',
        path: '',
        content: '# 未保存',
        updatedAt: now
      }
    ]);

    await service.clear('draft-1');
    expect(await service.list()).toEqual([]);
  });

  it('ignores corrupt recovery records', async () => {
    const directory = await createDirectory();
    const service = new RecoveryService(directory);

    await writeFile(join(directory, 'broken.json'), '{broken', 'utf8');

    expect(await service.list()).toEqual([]);
    await expect(access(join(directory, 'broken.json'))).rejects.toMatchObject({
      code: 'ENOENT'
    });
  });

  it('sanitizes IDs and rejects an empty sanitized ID', async () => {
    const directory = await createDirectory();
    const service = new RecoveryService(directory);

    const now = Date.now();
    await service.write({
      id: 'draft:../unsafe',
      title: '安全',
      path: '',
      content: 'x',
      updatedAt: now
    });

    expect((await service.list())[0].id).toBe('draftunsafe');
    await expect(
      service.write({ id: '...', title: '', path: '', content: 'x', updatedAt: now })
    ).rejects.toThrow(/id/i);
  });
  it('rejects drafts above 5 MB without writing them', async () => {
    const directory = await createDirectory();
    const service = new RecoveryService(directory);

    await expect(
      service.write({
        id: 'draft-huge',
        title: '过大',
        path: '',
        content: 'x'.repeat(MAX_RECOVERY_BYTES + 1),
        updatedAt: Date.now()
      })
    ).rejects.toThrow(/5 MB/);

    expect(await readdir(directory)).toEqual([]);
  });

  it('removes drafts older than 30 days', async () => {
    const directory = await createDirectory();
    const service = new RecoveryService(directory);
    const old = {
      id: 'draft-old',
      title: '旧草稿',
      path: '',
      content: 'old',
      updatedAt: Date.now() - 31 * 24 * 60 * 60 * 1000
    };
    await writeFile(
      join(directory, 'draft-old.json'),
      JSON.stringify(old),
      'utf8'
    );

    expect(await service.list()).toEqual([]);
    await expect(access(join(directory, 'draft-old.json'))).rejects.toMatchObject({
      code: 'ENOENT'
    });
  });

  it('keeps only the newest 50 drafts', async () => {
    const directory = await createDirectory();
    const service = new RecoveryService(directory);
    const now = Date.now();

    for (let index = 0; index < MAX_RECOVERY_ENTRIES + 7; index += 1) {
      await service.write({
        id: `draft-${index}`,
        title: `草稿 ${index}`,
        path: '',
        content: String(index),
        updatedAt: now - index
      });
    }

    const listed = await service.list();
    expect(listed).toHaveLength(MAX_RECOVERY_ENTRIES);
    expect(listed[0].id).toBe('draft-0');
    expect(listed.at(-1).id).toBe(`draft-${MAX_RECOVERY_ENTRIES - 1}`);
    expect(await readdir(directory)).toHaveLength(MAX_RECOVERY_ENTRIES);
  });

});
