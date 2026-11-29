import { undo } from '@codemirror/commands';
import { Buffer } from 'node:buffer';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FileService,
  atomicWriteFile,
  decodeMarkdownForConversion
} from '../src/main/file-service.js';
import { createEditor } from '../src/renderer/editor.js';
import {
  INSTANT_PREVIEW_MAX_CHARS,
  INSTANT_PREVIEW_MAX_LINES,
  shouldEnableInstantPreview
} from '../src/renderer/instant-preview.js';
import { createRecoveryCoordinator } from '../src/renderer/recovery-coordinator.js';
import {
  createInitialState,
  loadDocument,
  shouldPromptExternalOverwrite
} from '../src/renderer/state.js';

const temporaryDirectories = [];

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true })
    )
  );
});

async function temporaryDirectory() {
  const directory = await mkdtemp(join(tmpdir(), 'fucktypora-final-'));
  temporaryDirectories.push(directory);
  return directory;
}

function createService(directory) {
  return new FileService({
    userDataPath: join(directory, 'user-data'),
    dialog: {
      showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
      showSaveDialog: async () => ({ canceled: true, filePath: undefined })
    }
  });
}

describe('final data-integrity fixes', () => {
  it('resets undo history when the editor receives another document', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const editor = createEditor({ parent, initialValue: '第一份文档' });

    editor.view.dispatch({
      changes: { from: editor.view.state.doc.length, insert: '（已编辑）' }
    });
    editor.setValue('第二份文档');

    expect(undo(editor.view)).toBe(false);
    expect(editor.getValue()).toBe('第二份文档');
    editor.destroy();
  });

  it('keeps an existing file intact when atomic replacement fails', async () => {
    const directory = await temporaryDirectory();
    const filePath = join(directory, 'note.md');
    await writeFile(filePath, '原始内容', 'utf8');

    await expect(
      atomicWriteFile(filePath, Buffer.from('新内容'), {
        replace: async () => {
          throw new Error('rename failed');
        }
      })
    ).rejects.toThrow('rename failed');

    expect(await readFile(filePath, 'utf8')).toBe('原始内容');
  });

  it('does not fail a successful open or save because recent metadata cannot be written', async () => {
    const directory = await temporaryDirectory();
    const filePath = join(directory, 'note.md');
    await writeFile(filePath, '# 已存在', 'utf8');
    const service = createService(directory);
    service.touchRecent = vi.fn(async () => {
      throw new Error('recent list locked');
    });

    const opened = await service.openPath(filePath);
    const saved = await service.save({ path: filePath, content: '# 新内容' });

    expect(opened.content).toBe('# 已存在');
    expect(saved.content).toBe('# 新内容');
    expect(await readFile(filePath, 'utf8')).toBe('# 新内容');
  });

  it('previews a non-UTF8 file and converts it only through the explicit method', async () => {
    const directory = await temporaryDirectory();
    const filePath = join(directory, 'legacy.md');
    const gbText = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]);
    await writeFile(filePath, gbText);
    const service = createService(directory);

    const preview = decodeMarkdownForConversion(gbText);
    expect(preview).toMatchObject({
      text: '你好',
      needsEncodingConversion: true
    });
    expect((await service.openPath(filePath)).needsEncodingConversion).toBe(true);
    expect([...await readFile(filePath)]).toEqual([...gbText]);

    const converted = await service.convertToUtf8(filePath);
    expect(converted).toMatchObject({
      text: '你好',
      encoding: 'utf8',
      needsEncodingConversion: false
    });
    expect(await readFile(filePath, 'utf8')).toBe('你好');
  });

  it('prefers Big5 when the same bytes also decode as gb18030', () => {
    // "你好" in Big5. gb18030 accepts these bytes too, but produces rare
    // characters, so the common-character score must pick Big5.
    const big5 = Buffer.from([0xa7, 0x41, 0xa6, 0x6e]);
    const decoded = decodeMarkdownForConversion(big5);

    expect(decoded.text).toBe('你好');
    expect(decoded.encoding).toBe('big5');
  });

  it('keeps Latin-1 text instead of treating it as CJK legacy text', () => {
    const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9]);
    const decoded = decodeMarkdownForConversion(latin);

    expect(decoded.text).toBe('café');
    expect(decoded.encoding).toBe('windows-1252');
  });

  it('prompts for an external conflict even before the user acknowledges it', () => {
    const state = loadDocument(createInitialState(), {
      path: 'C:\\notes\\conflict.md',
      name: 'conflict.md',
      content: '# 当前'
    });

    expect(
      shouldPromptExternalOverwrite({ ...state, externalConflict: true })
    ).toBe(true);
    expect(
      shouldPromptExternalOverwrite({ ...state, externalAcknowledged: true })
    ).toBe(true);
    expect(
      shouldPromptExternalOverwrite({ ...state, externalConflict: true }, true)
    ).toBe(false);
  });

  it('disables live decorations for very large documents', () => {
    expect(
      shouldEnableInstantPreview({
        lineCount: INSTANT_PREVIEW_MAX_LINES + 1,
        length: 100,
        mode: 'instant'
      })
    ).toBe(false);
    expect(
      shouldEnableInstantPreview({
        lineCount: 10,
        length: INSTANT_PREVIEW_MAX_CHARS + 1,
        mode: 'instant'
      })
    ).toBe(false);
    expect(
      shouldEnableInstantPreview({ lineCount: 10, length: 100, mode: 'instant' })
    ).toBe(true);
  });

  it('leaves the split editor as plain source', () => {
    expect(
      shouldEnableInstantPreview({ lineCount: 10, length: 100, mode: 'split' })
    ).toBe(false);
    expect(
      shouldEnableInstantPreview({ lineCount: 10, length: 100, mode: 'source' })
    ).toBe(false);
  });

  it('waits for a pending recovery write before clearing its id', async () => {
    let finishWrite;
    const write = new Promise((resolve) => {
      finishWrite = resolve;
    });
    const clear = vi.fn(async () => true);
    const coordinator = createRecoveryCoordinator();
    coordinator.track('draft-a', write);

    const clearing = coordinator.clear('draft-a', clear);
    await Promise.resolve();
    expect(clear).not.toHaveBeenCalled();

    finishWrite();
    await clearing;
    expect(clear).toHaveBeenCalledWith('draft-a');
  });

  it('waits for every write sharing a recovery id before clearing it', async () => {
    let finishFirst;
    let finishSecond;
    const firstWrite = new Promise((resolve) => {
      finishFirst = resolve;
    });
    const secondWrite = new Promise((resolve) => {
      finishSecond = resolve;
    });
    const clear = vi.fn(async () => true);
    const coordinator = createRecoveryCoordinator();

    coordinator.track('draft-shared', firstWrite);
    coordinator.track('draft-shared', secondWrite);
    const clearing = coordinator.clear('draft-shared', clear);

    finishSecond();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(clear).not.toHaveBeenCalled();

    finishFirst();
    await clearing;
    expect(clear).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledWith('draft-shared');
  });

  it('clears again when a write is tracked while the first clear is running', async () => {
    let finishFirst;
    let finishLate;
    let releaseFirstClear;
    const firstClearStarted = new Promise((resolve) => {
      releaseFirstClear = resolve;
    });
    const firstWrite = new Promise((resolve) => {
      finishFirst = resolve;
    });
    const lateWrite = new Promise((resolve) => {
      finishLate = resolve;
    });
    const clear = vi.fn(async () => {
      if (clear.mock.calls.length === 1) {
        releaseFirstClear();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
    const coordinator = createRecoveryCoordinator();

    coordinator.track('draft-live', firstWrite);
    const clearing = coordinator.clear('draft-live', clear);
    finishFirst();
    await firstClearStarted;
    coordinator.track('draft-live', lateWrite);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(clear).toHaveBeenCalledOnce();

    finishLate();
    await clearing;
    expect(clear).toHaveBeenCalledTimes(2);
  });
});
