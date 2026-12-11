import { Buffer } from 'node:buffer';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FileService,
  MAX_DOCUMENT_BYTES,
  atomicWriteFile,
  decodeMarkdown,
  encodeMarkdown,
  normalizeRecentFiles
} from '../../src/main/file-service.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  );
});

async function createTemporaryDirectory() {
  const directory = await mkdtemp(join(tmpdir(), 'fucktypora-files-'));
  temporaryDirectories.push(directory);
  return directory;
}

describe('Markdown encoding', () => {
  it('round-trips UTF-8 and preserves the BOM', () => {
    const encoded = encodeMarkdown('# 标题\n', { bom: true });

    expect(decodeMarkdown(encoded)).toEqual({
      text: '# 标题\n',
      encoding: 'utf8',
      bom: true
    });
  });

  it('rejects binary content containing a NUL byte', () => {
    expect(() => decodeMarkdown(Buffer.from([0x23, 0x00, 0x41]))).toThrow(
      /NUL|binary/i
    );
  });

  it('does not add a BOM unless requested', () => {
    expect([...encodeMarkdown('text')]).toEqual([...Buffer.from('text', 'utf8')]);
  });
});

describe('normalizeRecentFiles', () => {
  it('deduplicates recent files, most recent first, with a 12 item limit', () => {
    const entries = Array.from({ length: 14 }, (_, index) => ({
      path: resolve('notes', `${index}.md`),
      name: `${index}.md`,
      openedAt: index
    }));
    const latestPath = resolve('notes', '13.md');
    entries.push({ path: latestPath, name: '13.md', openedAt: 99 });

    const result = normalizeRecentFiles(entries);

    expect(result).toHaveLength(12);
    expect(result[0].path).toBe(latestPath);
  });

  it('drops invalid entries and derives a missing display name', () => {
    const draftPath = resolve('notes', 'draft.md');
    const result = normalizeRecentFiles([
      null,
      { path: '', name: 'empty', openedAt: 5 },
      { path: draftPath, openedAt: 3 }
    ]);

    expect(result).toEqual([
      { path: draftPath, name: 'draft.md', openedAt: 3 }
    ]);
  });
});

describe('FileService', () => {
  it('brings the editor window forward before opening the file dialog', async () => {
    const directory = await createTemporaryDirectory();
    const calls = [];
    const window = {
      isDestroyed: () => false,
      isMinimized: () => false,
      show: () => calls.push('show'),
      focus: () => calls.push('focus')
    };
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      getWindow: () => window,
      dialog: {
        showOpenDialog: async (parent) => {
          calls.push('dialog');
          expect(parent).toBe(window);
          return { canceled: true, filePaths: [] };
        },
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    await service.openDialog();

    expect(calls).toEqual(['show', 'focus', 'dialog']);
  });

  it('rejects unsupported open paths before reading them', async () => {
    const directory = await createTemporaryDirectory();
    const filePath = join(directory, 'payload.exe');
    await writeFile(filePath, 'not a document', 'utf8');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    await expect(service.openPath(filePath)).rejects.toThrow(
      /Markdown and plain-text/i
    );
  });

  it('rejects unsupported save paths without creating a file', async () => {
    const directory = await createTemporaryDirectory();
    const filePath = join(directory, 'payload.bat');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    await expect(
      service.save({ path: filePath, content: 'echo unsafe' })
    ).rejects.toThrow(/Markdown and plain-text/i);
    await expect(readFile(filePath, 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    });
  });

  it('rejects document metadata and URLs outside the document allow-list', async () => {
    const directory = await createTemporaryDirectory();
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    await expect(service.getInfo(join(directory, 'secrets.json'))).rejects.toThrow(
      /Markdown and plain-text/i
    );
    expect(() => service.toFileUrl(join(directory, 'payload.exe'))).toThrow(
      /local image/i
    );
  });

  it('resolves only supported local images to file URLs', async () => {
    const directory = await createTemporaryDirectory();
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    expect(service.toFileUrl(join(directory, 'cover.PNG'))).toMatch(
      /^file:\/\/\/.*cover\.PNG$/
    );
  });

  it('saves pasted image data into a sibling assets directory', async () => {
    const directory = await createTemporaryDirectory();
    const documentPath = join(directory, 'note.md');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      now: () => Date.UTC(2026, 10, 29, 4, 30, 5, 123),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    const image = await service.saveImage(
      documentPath,
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      'png'
    );

    expect(image.markdownPath).toMatch(/^assets\/image-20261129-.*\.png$/);
    expect(await readFile(image.path)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
  });

  it('copies a dropped image and refuses unsupported image inputs', async () => {
    const directory = await createTemporaryDirectory();
    const documentPath = join(directory, 'note.md');
    const sourcePath = join(directory, 'photo.JPG');
    await writeFile(sourcePath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    const image = await service.importImage(documentPath, sourcePath);
    expect(image.markdownPath).toMatch(/^assets\/image-.*\.jpg$/);
    expect(await readFile(image.path)).toEqual(
      Buffer.from([0xff, 0xd8, 0xff, 0xd9])
    );

    await expect(
      service.saveImage(documentPath, Buffer.alloc(0), 'png')
    ).rejects.toThrow(/non-empty/);
    await expect(
      service.saveImage(documentPath, Buffer.from('x'), 'exe')
    ).rejects.toThrow(/Unsupported image/);
    await expect(
      service.importImage(documentPath, join(directory, 'payload.exe'))
    ).rejects.toThrow(/local image/i);
  });

  it('accepts only image data URLs and image file URLs from resolveImage', async () => {
    const directory = await createTemporaryDirectory();
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });
    const documentPath = join(directory, 'note.md');

    expect(
      service.resolveImage(documentPath, 'data:image/png;base64,AA==')
    ).toBe('data:image/png;base64,AA==');
    expect(service.resolveImage(documentPath, 'data:text/html,<b>x</b>')).toBe(
      ''
    );
    expect(service.resolveImage(documentPath, 'file:///C:/Windows/notepad.exe')).toBe(
      ''
    );
    expect(
      service.resolveImage(documentPath, 'file:///C:/notes/cover.png')
    ).toMatch(/^file:\/\/\/C:\/notes\/cover\.png$/i);
  });

  it('resolves relative preview images without refreshing recent files', async () => {
    const directory = await createTemporaryDirectory();
    const documentPath = join(directory, 'note.md');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });
    await service.save({ path: documentPath, content: '# 图片' });
    await service.writeRecent([]);

    await service.peekPath(documentPath);

    expect(service.resolveImage(documentPath, 'images/cover.png')).toMatch(
      /^file:\/\/\/.*images\/cover\.png$/
    );
    expect(await service.readRecent()).toEqual([]);
  });

  it('saves, reopens and remembers a Markdown file', async () => {
    const directory = await createTemporaryDirectory();
    const filePath = join(directory, 'note.md');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    const saved = await service.save({
      path: filePath,
      content: '# 本地笔记\n',
      bom: true
    });
    const reopened = await service.openPath(filePath);
    const recent = await service.readRecent();

    expect(saved).toMatchObject({
      path: filePath,
      name: 'note.md',
      content: '# 本地笔记\n',
      bom: true
    });
    expect(reopened.content).toBe('# 本地笔记\n');
    expect(recent).toHaveLength(1);
    expect(recent[0].path).toBe(filePath);
    expect(await readFile(filePath, 'utf8')).toContain('# 本地笔记');
  });

  it('removes missing recent files while reading them', async () => {
    const directory = await createTemporaryDirectory();
    const missingPath = join(directory, 'missing.md');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    await service.writeRecent([
      { path: missingPath, name: 'missing.md', openedAt: 1 }
    ]);

    expect(await service.readRecent()).toEqual([]);
  });

  it('returns file metadata and null for missing paths', async () => {
    const directory = await createTemporaryDirectory();
    const filePath = join(directory, 'meta.md');
    await writeFile(filePath, 'hello', 'utf8');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    expect(await service.getInfo(filePath)).toMatchObject({
      path: filePath,
      name: 'meta.md',
      size: 5
    });
    expect(await service.getInfo(join(directory, 'missing.md'))).toBeNull();
  });

  it('adds a Markdown extension when Save As returns a bare path', async () => {
    const directory = await createTemporaryDirectory();
    const targetPath = join(directory, 'untitled');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: false, filePath: targetPath })
      }
    });

    const saved = await service.saveAs({ content: '# 新文档' });

    expect(saved.path).toBe(`${targetPath}.md`);
    expect(await readFile(`${targetPath}.md`, 'utf8')).toBe('# 新文档');
  });

  it('rejects a missing or non-string save payload before touching the file', async () => {
    const directory = await createTemporaryDirectory();
    const filePath = join(directory, 'note.md');
    await writeFile(filePath, '原始内容', 'utf8');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    await expect(service.save({ path: filePath })).rejects.toThrow(
      /content must be a string/i
    );
    await expect(
      service.save({ path: filePath, content: undefined })
    ).rejects.toThrow(/content must be a string/i);
    expect(await readFile(filePath, 'utf8')).toBe('原始内容');
  });

  it('refuses a stale save and writes only after an explicit force', async () => {
    const directory = await createTemporaryDirectory();
    const filePath = join(directory, 'note.md');
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    const first = await service.save({ path: filePath, content: 'v1' });
    await writeFile(filePath, '外部版本', 'utf8');

    await expect(
      service.save({
        path: filePath,
        content: 'v2',
        expectedMtimeMs: first.mtimeMs
      })
    ).rejects.toThrow(/FT_STALE_FILE/);
    expect(await readFile(filePath, 'utf8')).toBe('外部版本');

    await service.save({
      path: filePath,
      content: 'v2',
      expectedMtimeMs: first.mtimeMs,
      force: true
    });
    expect(await readFile(filePath, 'utf8')).toBe('v2');
  });

  it('rejects documents above the 10 MB opening limit before decoding them', async () => {
    const directory = await createTemporaryDirectory();
    const filePath = join(directory, 'huge.txt');
    await writeFile(filePath, Buffer.alloc(MAX_DOCUMENT_BYTES + 1, 0x61));
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    await expect(service.openPath(filePath)).rejects.toThrow(
      /FT_FILE_TOO_LARGE/
    );
  });

  it('flushes and closes the temporary file before replacing the target', async () => {
    const calls = [];
    const handle = {
      writeFile: async () => calls.push('write'),
      sync: async () => calls.push('sync'),
      close: async () => calls.push('close')
    };

    await atomicWriteFile('C:\notes\note.md', Buffer.from('data'), {
      open: async () => {
        calls.push('open');
        return handle;
      },
      replace: async () => calls.push('replace'),
      remove: async () => calls.push('remove')
    });

    expect(calls).toEqual(['open', 'write', 'sync', 'close', 'replace']);
  });

  it('lists subdirectories before Markdown files and ignores hidden/asset directories', async () => {
    const directory = await createTemporaryDirectory();
    await mkdir(join(directory, 'docs'));
    await mkdir(join(directory, 'assets'));
    await mkdir(join(directory, '.git'));
    await writeFile(join(directory, 'note.md'), '# A', 'utf8');
    await writeFile(join(directory, 'image.png'), Buffer.from([1, 2, 3]));
    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    const listing = await service.listFolder(directory);
    expect(listing.entries.map((entry) => [entry.name, entry.isDirectory])).toEqual([
      ['docs', true],
      ['note.md', false]
    ]);
  });

  it('creates, renames, clears recent, lists recursively, and inlines local images in HTML', async () => {
    const directory = await createTemporaryDirectory();
    await mkdir(join(directory, 'sub'));
    await mkdir(join(directory, 'assets'));
    await writeFile(
      join(directory, 'assets', 'pic.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );

    const service = new FileService({
      userDataPath: join(directory, 'user-data'),
      dialog: {
        showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
        showSaveDialog: async () => ({ canceled: true, filePath: undefined })
      }
    });

    const created = await service.createFileInFolder(directory, 'draft');
    expect(created.name).toBe('draft.md');
    expect(created.path).toBe(join(directory, 'draft.md'));

    await service.openPath(created.path);
    expect(await service.readRecent()).toHaveLength(1);

    const renamed = await service.renameDocument(created.path, 'final');
    expect(renamed.name).toBe('final.md');
    expect((await service.readRecent())[0].name).toBe('final.md');

    await service.createFileInFolder(join(directory, 'sub'), 'nested.md');
    const recursive = await service.listFolderFilesRecursive(directory);
    expect(recursive.map((entry) => entry.name)).toEqual(['final.md', 'nested.md']);

    const inlined = await service.inlineLocalImagesInHtml(
      '<p><img src="assets/pic.png" alt="pic"><img src="https://example.com/a.png"></p>',
      renamed.newPath
    );
    expect(inlined).toContain('src="data:image/png;base64,iVBORw=="');
    expect(inlined).toContain('src="https://example.com/a.png"');

    await service.clearRecent();
    expect(await service.readRecent()).toEqual([]);
  });
});
