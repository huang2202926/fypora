# 墨屿 Inkstone

墨屿是一个本地优先的 Windows Markdown 编辑器，提供接近 Typora 的单栏专注写作体验，但拥有独立实现、界面、图标与主题。

## 功能

- 即时渲染、源码和左右分栏三种写作视图。
- 标题、粗体、斜体、删除线、引用、列表、任务列表、表格、链接、图片和代码高亮。
- 新建、打开、保存、另存为、拖放文件和最近文档。
- 文档大纲、标题跳转、字数与字符统计。
- 浅色与深色主题、专注模式和打字机模式。
- 800ms 自动恢复草稿、未保存关闭保护与外部文件修改提示。
- 导出经过净化处理的独立 HTML。
- 完全离线运行，不上传文档或遥测数据。

## 环境

- Windows 10 或 Windows 11
- Node.js 20 或更高版本
- npm 10 或更高版本

## 安装与运行

```powershell
npm install
npm run dev
```

`npm run dev` 启动带热更新的开发版本。运行已构建的本地预览：

```powershell
npm start
```

`npm start` 会先构建主进程、预加载层和渲染层，再启动 Electron，因此全新检出后也可以直接运行。

## 测试与构建

```powershell
npm test
npm run build
npm run dist:win
```

Windows 产物写入 `dist/`：

- `Inkstone-<version>-<arch>.exe`：便携版，无需安装。
- `Inkstone-Setup-<version>-<arch>.exe`：NSIS 安装版。

当前版本示例：`Inkstone-0.1.0-x64.exe` 与 `Inkstone-Setup-0.1.0-x64.exe`。

## 打开文件

可以通过以下方式打开 `.md`、`.markdown` 或 `.txt` 文档：

- 点击左侧“打开文件”或按 `Ctrl+O`。
- 将文件拖入应用窗口。
- 使用 Windows“打开方式”选择 `Inkstone.exe`。
- 将文件路径作为启动参数传入便携版，例如 `Inkstone.exe D:\写作\笔记.md`。

应用只保留一个编辑器实例；在应用已经运行时再次打开文件，会把该文件交给现有窗口。

## 快捷键

| 操作 | 快捷键 |
|---|---|
| 新建 | `Ctrl+N` |
| 打开 | `Ctrl+O` |
| 保存 | `Ctrl+S` |
| 另存为 | `Ctrl+Shift+S` |
| 粗体 | `Ctrl+B` |
| 斜体 | `Ctrl+I` |
| 插入链接 | `Ctrl+K` |
| 查找 | `Ctrl+F` |
| 命令面板 | `Ctrl+Shift+P` |
| 即时模式 | `Ctrl+Shift+1` |
| 源码模式 | `Ctrl+Shift+2` |
| 分栏模式 | `Ctrl+Shift+3` |
| 切换主题 | `Ctrl+Shift+T` |
| 导出 HTML | `Ctrl+Shift+E` |
| 专注模式 | `F11` |
| 退出专注模式或关闭浮层 | `Escape` |

打字机模式和文档导航可从“视图”“文件”菜单或命令面板调用。

## 本地数据

文档始终以原始 Markdown 保存，应用不会用渲染后的 HTML 覆盖源文件。编辑器内容、最近文件和恢复草稿仅存储在本机 Electron 用户数据目录。正常保存后会清除对应恢复记录；应用异常退出时，下次启动会提示恢复或丢弃草稿。

打开文件和保存文件只接受 `.md`、`.markdown` 和 `.txt`。外部链接只允许 `http:` 和 `https:`，并交由系统默认浏览器打开。

## 与 Typora 的差异

墨屿参考了 Typora 的“沉浸式单栏即时渲染”产品思路，但未复制 Typora 的源代码、图标、字体、截图、主题或其他品牌素材。墨屿使用 CodeMirror 6 保留 Markdown 源文本作为唯一数据源，首版不包含云同步、插件市场、公式编辑器和 PDF 导出。

## 许可证

MIT
