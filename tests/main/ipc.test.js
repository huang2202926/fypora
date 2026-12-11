import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerIpcHandlers } from '../../src/main/ipc.js';

const directories = [];

async function createHarness(overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'fucktypora-ipc-'));
  directories.push(directory);
  const handles = new Map();
  const listeners = new Map();
  const window = {
    isDestroyed: () => false,
    webContents: { send: vi.fn() }
  };
  const ipcMain = {
    handle: (channel, listener) => handles.set(channel, listener),
    on: (channel, listener) => listeners.set(channel, listener),
    removeHandler: (channel) => handles.delete(channel),
    removeAllListeners: (channel) => listeners.delete(channel)
  };
  const dialog = {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
    showSaveDialog: vi.fn(async () => ({ canceled: true, filePath: undefined }))
  };
  const shell = {
    openExternal: vi.fn(async () => {}),
    trashItem: vi.fn(async () => {}),
    showItemInFolder: vi.fn()
  };
  const clipboard = {
    readImage: vi.fn(() => ({
      isEmpty: () => true,
      toPNG: () => Buffer.alloc(0)
    }))
  };
  const api = registerIpcHandlers({
    ipcMain,
    app: { getPath: () => join(directory, 'user-data') },
    clipboard,
    dialog,
    shell,
    getWindow: () => window,
    getPendingOpenPath: () => null,
    showAboutDialog: vi.fn(),
    setDocumentDirty: vi.fn(),
    setWindowTheme: vi.fn(),
    approveClose: vi.fn(),
    exportPdf: vi.fn(async () => null),
    setSpellCheck: vi.fn(),
    ...overrides
  });
  const event = { sender: window.webContents };
  return {
    api,
    clipboard,
    dialog,
    directory,
    event,
    handles,
    ipcMain,
    listeners,
    shell,
    window,
    invoke: (channel, ...args) => handles.get(channel)(event, ...args)
  };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(
    directories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  );
});

describe('IPC handlers', () => {
  it('rejects calls from a different renderer', async () => {
    const harness = await createHarness();
    const foreign = { sender: {} };

    await expect(harness.handles.get('file:recent')(foreign)).rejects.toThrow(
      /active editor window/i
    );
    expect(await harness.invoke('file:recent')).toEqual([]);
  });

  it('only opens http and https URLs externally', async () => {
    const harness = await createHarness();

    await expect(
      harness.invoke('system:open-external', 'javascript:alert(1)')
    ).rejects.toThrow(/HTTP and HTTPS/i);
    await harness.invoke('system:open-external', 'https://example.com/a');
    expect(harness.shell.openExternal).toHaveBeenCalledWith(
      'https://example.com/a'
    );
  });

  it('exports sanitized HTML through the save dialog', async () => {
    const harness = await createHarness();
    const target = join(harness.directory, 'export.html');
    harness.dialog.showSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: target
    });

    expect(await harness.invoke('file:export-html', { html: '<p>x</p>' })).toBe(
      target
    );
    expect(await readFile(target, 'utf8')).toBe('<p>x</p>');
    await expect(
      harness.invoke('file:export-html', { html: '   ' })
    ).rejects.toThrow(/HTML content/i);
  });

  it('loads remote images as data URLs and rejects non-images', async () => {
    const harness = await createHarness();
    const fetchMock = vi.fn(async (url) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'image/png' },
      arrayBuffer: async () => Buffer.from([1, 2, 3])
    }));
    vi.stubGlobal('fetch', fetchMock);

    expect(
      await harness.invoke('system:fetch-image', 'https://example.com/a.png')
    ).toBe('data:image/png;base64,AQID');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/a.png',
      { redirect: 'follow' }
    );

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => 'text/html' },
      arrayBuffer: async () => Buffer.from('<html>')
    });
    await expect(
      harness.invoke('system:fetch-image', 'https://example.com/a.html')
    ).rejects.toThrow(/not an image/i);
  });

  it('saves a clipboard image into the document assets folder', async () => {
    const harness = await createHarness();
    harness.clipboard.readImage.mockReturnValue({
      isEmpty: () => false,
      toPNG: () => Buffer.from([0x89, 0x50, 0x4e, 0x47])
    });
    const documentPath = join(harness.directory, 'note.md');

    const image = await harness.invoke('file:save-clipboard-image', documentPath);

    expect(image.markdownPath).toMatch(/^assets\/image-.*\.png$/);
    expect(await readFile(image.path)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
  });

  it('round-trips recovery entries and disposes channels', async () => {
    const harness = await createHarness();
    const entry = {
      id: 'draft-ipc',
      title: '草稿',
      path: '',
      content: 'abc',
      updatedAt: Date.now()
    };

    await harness.invoke('recovery:write', entry);
    expect(await harness.invoke('recovery:list')).toHaveLength(1);
    await harness.invoke('recovery:clear', 'draft-ipc');
    expect(await harness.invoke('recovery:list')).toEqual([]);

    harness.api.dispose();
    expect(harness.handles.size).toBe(0);
    expect(harness.listeners.size).toBe(0);
  });

  it('handles folder actions, recent clearing, PDF export, and spellcheck', async () => {
    const exportPdf = vi.fn(async ({ defaultPath }) =>
      join(harnessDirectoryFallback(), defaultPath)
    );
    const setSpellCheck = vi.fn();
    const harness = await createHarness({ exportPdf, setSpellCheck });
    function harnessDirectoryFallback() {
      return harness.directory;
    }

    const created = await harness.invoke(
      'file:create-in-folder',
      harness.directory,
      'hello'
    );
    expect(created.name).toBe('hello.md');

    const renamed = await harness.invoke(
      'file:rename',
      created.path,
      'world.md'
    );
    expect(renamed.name).toBe('world.md');

    await harness.invoke('file:reveal', renamed.newPath);
    expect(harness.shell.showItemInFolder).toHaveBeenCalledWith(renamed.newPath);

    await harness.invoke('file:trash', renamed.newPath);
    expect(harness.shell.trashItem).toHaveBeenCalledWith(renamed.newPath);

    await harness.invoke('file:clear-recent');
    expect(await harness.invoke('file:recent')).toEqual([]);

    const pdfPath = await harness.invoke('file:export-pdf', {
      html: '<p>hi</p>',
      defaultPath: 'doc.pdf'
    });
    expect(exportPdf).toHaveBeenCalledWith({
      html: '<p>hi</p>',
      defaultPath: 'doc.pdf'
    });
    expect(pdfPath).toBe(join(harness.directory, 'doc.pdf'));

    await harness.invoke('system:set-spellcheck', true);
    expect(setSpellCheck).toHaveBeenCalledWith(true);

    harness.api.dispose();
  });
});
