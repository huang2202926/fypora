import { describe, expect, it, vi } from 'vitest';
import { buildMacMenuTemplate } from '../../src/main/mac-menu.js';

describe('macOS application menu', () => {
  it('provides app, edit, view, and window menus with standard roles', () => {
    const onAbout = vi.fn();
    const template = buildMacMenuTemplate({
      appName: 'FuckTypora',
      onAbout
    });

    expect(template.map((item) => item.label)).toEqual([
      'FuckTypora',
      '编辑',
      '视图',
      '窗口'
    ]);

    const aboutItem = template[0].submenu.find(
      (item) => item.label === '关于 FuckTypora'
    );
    expect(aboutItem).toBeDefined();
    aboutItem.click();
    expect(onAbout).toHaveBeenCalledOnce();

    const editRoles = template[1].submenu
      .map((item) => item.role)
      .filter(Boolean);
    expect(editRoles).toEqual([
      'undo',
      'redo',
      'cut',
      'copy',
      'paste',
      'selectAll'
    ]);

    const windowRoles = template[3].submenu
      .map((item) => item.role)
      .filter(Boolean);
    expect(windowRoles).toEqual(['minimize', 'zoom', 'close']);
  });
});
