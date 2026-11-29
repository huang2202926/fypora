import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  const app = {
    requestSingleInstanceLock: vi.fn(() => false),
    quit: vi.fn(),
    on: vi.fn(),
    whenReady: vi.fn()
  };

  return {
    app,
    BrowserWindow: vi.fn(),
    dialog: { showMessageBox: vi.fn() },
    ipcMain: { handle: vi.fn(), on: vi.fn() },
    Menu: { setApplicationMenu: vi.fn() },
    nativeTheme: {},
    shell: { openExternal: vi.fn() },
    clipboard: { readImage: vi.fn() }
  };
});

vi.mock('electron', () => electronMock);

const { attachRendererResilience } = await import('../../src/main/index.js');

const attachedWindows = [];

afterEach(() => {
  for (const harness of attachedWindows.splice(0)) {
    harness.cleanup();
  }
});

function createHarness() {
  const contents = new EventEmitter();
  contents.reload = vi.fn();
  contents.isDestroyed = vi.fn(() => false);

  const window = new EventEmitter();
  window.webContents = contents;
  window.destroy = vi.fn();
  window.close = vi.fn();
  window.isDestroyed = vi.fn(() => false);

  const dialog = {
    showMessageBox: vi.fn().mockResolvedValue({ response: 0 })
  };
  const logger = { error: vi.fn() };
  const cleanup = attachRendererResilience(window, { dialog, logger });
  const harness = { contents, dialog, logger, window, cleanup };
  attachedWindows.push(harness);
  return harness;
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('renderer process resilience', () => {
  it('listens for crashes and unresponsive renderers', () => {
    const { contents } = createHarness();

    expect(contents.listenerCount('render-process-gone')).toBe(1);
    expect(contents.listenerCount('unresponsive')).toBe(1);
    expect(contents.listenerCount('responsive')).toBe(1);
  });

  it('offers a reload after a renderer crash and reloads when confirmed', async () => {
    const { contents, dialog, window } = createHarness();

    contents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
    await settle();

    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    const [owner, options] = dialog.showMessageBox.mock.calls[0];
    expect(owner).toBe(window);
    expect(options).toMatchObject({
      type: 'error',
      title: '页面已停止运行',
      message: '编辑窗口意外停止运行'
    });
    expect(options.buttons[0]).toBe('重新载入');
    expect(options.detail).toContain('尚未保存');
    expect(contents.reload).toHaveBeenCalledTimes(1);
  });

  it('shows only one crash dialog while it is open', async () => {
    const { contents, dialog } = createHarness();
    let resolveDialog;
    dialog.showMessageBox.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDialog = resolve;
        })
    );

    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    await settle();

    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);

    resolveDialog({ response: 0 });
    await settle();
    expect(contents.reload).toHaveBeenCalledTimes(1);
  });

  it('warns once for an unresponsive renderer until it becomes responsive', async () => {
    const { contents, dialog } = createHarness();
    dialog.showMessageBox.mockResolvedValue({ response: 1 });

    contents.emit('unresponsive');
    await settle();
    contents.emit('unresponsive');
    await settle();

    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
    expect(dialog.showMessageBox.mock.calls[0][1].buttons).toEqual([
      '重新载入',
      '继续等待'
    ]);
    expect(contents.reload).not.toHaveBeenCalled();

    contents.emit('responsive');
    contents.emit('unresponsive');
    await settle();
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(2);
  });

  it('closes the window safely when the user declines a crash reload', async () => {
    const { contents, dialog, window } = createHarness();
    dialog.showMessageBox.mockResolvedValue({ response: 1 });

    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    await settle();

    expect(contents.reload).not.toHaveBeenCalled();
    expect(window.destroy).toHaveBeenCalledTimes(1);
    expect(contents.listenerCount('render-process-gone')).toBe(0);

    contents.emit('unresponsive');
    await settle();
    expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
  });

  it('closes the window when reloading throws', async () => {
    const { contents, logger, window } = createHarness();
    contents.reload.mockImplementation(() => {
      throw new Error('renderer is gone');
    });

    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    await settle();

    expect(window.destroy).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to reload the editor window.',
      expect.any(Error)
    );
  });

  it('does not touch a window that was destroyed while the dialog was open', async () => {
    const { contents, dialog, window } = createHarness();
    let destroyed = false;
    window.isDestroyed.mockImplementation(() => destroyed);
    dialog.showMessageBox.mockImplementation(async () => {
      destroyed = true;
      return { response: 0 };
    });

    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    await settle();

    expect(contents.reload).not.toHaveBeenCalled();
    expect(window.destroy).not.toHaveBeenCalled();
  });

  it('closes the window if the main frame fails to load after a reload', async () => {
    const { contents, window } = createHarness();

    contents.emit('render-process-gone', {}, { reason: 'crashed' });
    await settle();
    expect(contents.reload).toHaveBeenCalledTimes(1);

    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:///app', false);
    expect(window.destroy).not.toHaveBeenCalled();

    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'file:///app', true);
    expect(window.destroy).toHaveBeenCalledTimes(1);
  });
});
