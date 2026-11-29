import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { RecoveryService } from '../../src/main/recovery-service.js';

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

    await service.write({
      id: 'draft-1',
      title: '草稿',
      path: '',
      content: '# 未保存',
      updatedAt: 1
    });

    expect(await service.list()).toEqual([
      {
        id: 'draft-1',
        title: '草稿',
        path: '',
        content: '# 未保存',
        updatedAt: 1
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
  });

  it('sanitizes IDs and rejects an empty sanitized ID', async () => {
    const directory = await createDirectory();
    const service = new RecoveryService(directory);

    await service.write({
      id: 'draft:../unsafe',
      title: '安全',
      path: '',
      content: 'x',
      updatedAt: 2
    });

    expect((await service.list())[0].id).toBe('draftunsafe');
    await expect(
      service.write({ id: '...', title: '', path: '', content: 'x', updatedAt: 3 })
    ).rejects.toThrow(/id/i);
  });
});
