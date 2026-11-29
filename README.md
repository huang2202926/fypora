# FuckTypora

![FuckTypora 图标](build/icon.png)

FuckTypora 是一个本地优先的 Windows Markdown 编辑器，提供接近 Typora 的单栏专注写作体验，但拥有独立实现、界面与主题。

## 功能

- 即时渲染、源码和左右分栏三种写作视图；即时模式默认只读预览，双击正文进入编辑，按 `Esc` 或点击编辑区外退出。
- 即时模式下表格按行编辑：当前行显示源码，其余行保持表格外观，按 `Esc` 恢复整表渲染。
- 标题、粗体、斜体、删除线、引用、列表、任务列表、表格、链接、图片和代码高亮。
- 新建、打开、保存、另存为、拖放文件和最近文档。
- 侧栏分成“文件”和“大纲”两个标签页，标题跳转（分栏模式下预览会跟着定位）、字数与字符统计。
- 分栏左边是 Markdown 源码，右边是渲染后的实时预览，两边按源码行双向同步滚动。
- 预览里的本地图片按文档所在目录解析；远程图片默认不请求，点击后才通过主进程加载。
- 粘贴或拖入图片时自动保存到文档旁的 `assets/` 目录，并插入相对路径 Markdown。
- 任务列表可直接点击勾选；预览标题带稳定锚点，文内 `#标题` 链接会在预览内跳转。
- 浅色与深色主题、专注模式和打字机模式；字号、行宽与正文字体可在“外观偏好设置”中调整。
- 800ms 自动恢复草稿、未保存关闭保护、保存前磁盘修改冲突确认与外部文件修改提示。
- 导出经过净化处理的独立 HTML，代码块带高亮配色。
- 文档内容与遥测数据不会上传；只有用户主动点击远程图片或外部链接时才会发起网络请求。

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

- `FuckTypora-<version>-<arch>.exe`：便携版，无需安装。
- `FuckTypora-Setup-<version>-<arch>.exe`：NSIS 安装版。

当前版本示例：`FuckTypora-0.1.0-x64.exe` 与 `FuckTypora-Setup-0.1.0-x64.exe`。

## 打开文件

可以通过以下方式打开 `.md`、`.markdown` 或 `.txt` 文档：

- 点击左侧“打开文件”或按 `Ctrl+O`。
- 将文件拖入应用窗口。
- 使用 Windows“打开方式”选择 `FuckTypora.exe`。
- 将文件路径作为启动参数传入便携版，例如 `FuckTypora.exe D:\写作\笔记.md`。

应用只保留一个编辑器实例；在应用已经运行时再次打开文件，会把该文件交给现有窗口。

安装向导完成页上有默认勾选的「将 FuckTypora 设为 .md 的默认打开方式」，取消勾选则完全不写注册表；勾选只改当前用户的 `HKCU\Software\Classes\.md`，并会清除 Windows 现有的 `.md` `UserChoice` 记录——Windows 10/11 优先认那条带哈希校验的记录，不删就压不过 Typora，代价是原先选定的默认程序被替换，之后在「设置」里重新指定也会再次覆盖它。卸载只撤销仍指向 FuckTypora 的那部分写入，不碰 `UserChoice`。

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
| 外观偏好设置 | `Ctrl+,` |
| 即时模式 | `Ctrl+Shift+1` |
| 源码模式 | `Ctrl+Shift+2` |
| 分栏模式 | `Ctrl+Shift+3` |
| 切换主题 | `Ctrl+Shift+T` |
| 导出 HTML | `Ctrl+Shift+E` |
| 专注模式 | `F11` |
| 退出专注模式或关闭浮层 | `Escape` |

窗口不带原生菜单栏，所有命令都收在命令面板里（`Ctrl+Shift+P`），包括打字机模式、浅色/深色主题切换与“关于 FuckTypora”。

## 本地数据

文档始终以原始 Markdown 保存，应用不会用渲染后的 HTML 覆盖源文件。编辑器内容、最近文件和恢复草稿仅存储在本机 Electron 用户数据目录。正常保存后会清除对应恢复记录；应用异常退出时，下次启动会提示恢复或丢弃草稿。

打开文件和保存文件只接受 `.md`、`.markdown` 和 `.txt`。单个文档超过 10 MB 时不会打开，避免整读大文件卡死界面。保存时会核对打开时的修改时间；若磁盘文件已被其他程序改动，会先询问是否覆盖。恢复草稿单条上限 5 MB，超过 30 天或总量超过 50 条的旧草稿会自动清理。外部链接只允许 `http:` 和 `https:`，并交由系统默认浏览器打开。

## 与 Typora 的差异

名字和图标都是对 Typora 的戏仿。FuckTypora 与 Typora 没有任何关联、赞助或授权关系，Typora 是其各自所有者的商标。

代码层面没有复用 Typora 的源代码、主题、字体文件或截图：编辑器基于 CodeMirror 6，Markdown 源文本始终是唯一数据源，渲染走 markdown-it 加 DOMPurify。首版不包含云同步、插件市场、公式编辑器和 PDF 导出。

应用图标是个例外：它直接拿 Typora 的官方图标当被踢的对象。自用和戏仿用途没问题，但如果要正式分发给别人，建议先换成一张原创图形。

## 许可证

MIT
