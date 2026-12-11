# FuckTypora

![FuckTypora 图标](build/icon.png)

FuckTypora 是一个本地优先的 Windows Markdown 编辑器，提供接近 Typora 的单栏专注写作体验，但拥有独立实现、界面与主题。

## 功能

- 即时渲染、源码和左右分栏三种写作视图；即时模式默认以只读渲染视图展示，双击正文任意位置进入编辑态，按 `Esc` 退出编辑态；支持括号与引号自动配对（可在偏好设置中开关）。
- 即时模式下表格按行编辑：当前行显示源码，其余行保持表格外观。
- 标题、粗体、斜体、删除线、行内代码、引用、列表、任务列表、表格、链接、图片、代码高亮和离线 Mermaid 流程图渲染（双击即可编辑源码，按 `Esc` 恢复渲染视图）；支持键盘可导航的右键上下文菜单（含链接、图片路径与撤销/重做）。
- 多标签页写作：打开多个文档时自动以标签页切换，新建、打开、保存、另存为、拖放文件、`Ctrl+P` 快速打开与最近文档（支持清空）。
- 侧栏“文件”与“大纲”面板：文件夹支持可折叠树形展开、关键词筛选、文件变更自动刷新以及右键新建/重命名/移至回收站/在资源管理器中显示；大纲支持标题筛选与层级折叠；状态栏支持全文、选区字数与预计阅读时长统计。
- 分栏左边是 Markdown 源码，右边是渲染后的实时预览，两边按源码行双向同步滚动。
- 预览里的本地图片按文档所在目录解析；远程图片默认不请求，点击后才通过主进程加载。
- 粘贴或拖入图片时自动保存到文档旁的 `assets/` 目录，并插入相对路径 Markdown。
- 任务列表可直接点击勾选；预览标题带稳定锚点，文内 `#标题` 链接会在预览内跳转。
- 浅色、深色与跟随系统三种主题（启动自动记忆上次主题、窗口大小与位置）、专注模式和打字机模式；字号、行宽、正文字体、自动配对、自动保存、启动恢复上次会话和英文拼写检查均可在“外观偏好设置”中调整。
- 800ms 自动恢复草稿、可选 1.5s 自动保存、未保存关闭保护、外部修改静默重载（有本地改动时提示冲突）、文件删除提示以及保存前磁盘修改冲突确认。
- 命令面板（`Ctrl+Shift+P`）支持拼音首字母模糊搜索、最近使用命令置顶、`@` 跳转标题、`:` 跳转行号。
- 导出 HTML 自动沿用当前字体与行宽偏好、内置深色模式自适应配色并自动内嵌本地图片；支持直接导出为 PDF（`Ctrl+Shift+D`）。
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

### macOS `.pkg` 构建（Apple Silicon / arm64）

`.pkg` 安装包依赖 macOS 原生工具 `pkgbuild` 与 `productbuild`，需在 macOS 上本地运行或通过 GitHub Actions 构建：

- **macOS 本地打包**（输出 `dist/FuckTypora-0.1.0-arm64.pkg`）：
  ```bash
  npm run dist:mac:pkg
  ```
- **GitHub Actions 自动构建**：仓库已内置 [`.github/workflows/build-mac-pkg.yml`](.github/workflows/build-mac-pkg.yml)。将代码推送到 GitHub 后，可在 **Actions -> Build macOS PKG** 中手动触发（`Run workflow`），或推送 `v*` 标签自动触发；构建完成后可在工作流页面下载 `FuckTypora-macOS-arm64-pkg` Artifact。
- **未签名安装提示**：默认工作流不进行 Apple Developer ID 签名。首次在 macOS 上安装时若遇到 Gatekeeper 拦截，可右键点击 `.pkg` 选择「打开」，或在「系统设置 -> 隐私与安全性」中点击「仍要打开」。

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
| 快速打开文档 | `Ctrl+P` |
| 保存 | `Ctrl+S` |
| 另存为 | `Ctrl+Shift+S` |
| 关闭当前标签页 | `Ctrl+W` |
| 切换上 / 下一个标签页 | `Ctrl+Shift+Tab` / `Ctrl+Tab` |
| 粗体 | `Ctrl+B` |
| 斜体 | `Ctrl+I` |
| 删除线 | `Alt+Shift+5` |
| 行内代码 | ``Ctrl+Shift+` `` |
| 插入链接 | `Ctrl+K` |
| 清除格式 | `Ctrl+\` |
| 一级至六级标题 | `Ctrl+1` ~ `Ctrl+6` |
| 普通正文段落 | `Ctrl+0` |
| 引用块 | `Ctrl+Shift+Q` |
| 代码块 | `Ctrl+Shift+K` |
| 无序 / 有序列表 | `Ctrl+Shift+]` / `Ctrl+Shift+[` |
| 任务列表 | `Ctrl+Shift+X` |
| 插入表格 | `Ctrl+T` |
| 查找与替换 | `Ctrl+F` |
| 命令面板 | `Ctrl+Shift+P` |
| 外观偏好设置 | `Ctrl+,` |
| 切换即时 / 源码模式 | `Ctrl+/` |
| 显示 / 隐藏侧栏 | `Ctrl+Shift+L` |
| 即时模式 | `Ctrl+Shift+1` |
| 源码模式 | `Ctrl+Shift+2` |
| 分栏模式 | `Ctrl+Shift+3` |
| 切换主题 | `Ctrl+Shift+T` |
| 导出 HTML | `Ctrl+Shift+E` |
| 导出 PDF | `Ctrl+Shift+D` |
| 专注模式 | `F8` / `F11` |
| 打字机模式 | `F9` |
| 退出专注模式或关闭浮层 | `Escape` |

窗口不带原生菜单栏，所有命令都收在命令面板里（`Ctrl+Shift+P`），包括打字机模式、浅色/深色主题切换与“关于 FuckTypora”。

## 本地数据

文档始终以原始 Markdown 保存，应用不会用渲染后的 HTML 覆盖源文件。编辑器内容、最近文件和恢复草稿仅存储在本机 Electron 用户数据目录。正常保存后会清除对应恢复记录；应用异常退出时，下次启动会提示恢复或丢弃草稿。

打开文件和保存文件只接受 `.md`、`.markdown` 和 `.txt`。单个文档超过 10 MB 时不会打开，避免整读大文件卡死界面。保存时会核对打开时的修改时间；若磁盘文件已被其他程序改动，会先询问是否覆盖。恢复草稿单条上限 5 MB，超过 30 天或总量超过 50 条的旧草稿会自动清理。外部链接只允许 `http:` 和 `https:`，并交由系统默认浏览器打开。

## 与 Typora 的差异

名字和图标都是对 Typora 的戏仿。FuckTypora 与 Typora 没有任何关联、赞助或授权关系，Typora 是其各自所有者的商标。

代码层面没有复用 Typora 的源代码、主题、字体文件或截图：编辑器基于 CodeMirror 6，Markdown 源文本始终是唯一数据源，渲染走 markdown-it 加 DOMPurify。当前版本不包含云同步、插件市场和公式编辑器。

应用图标是个例外：它直接拿 Typora 的官方图标当被踢的对象。自用和戏仿用途没问题，但如果要正式分发给别人，建议先换成一张原创图形。

## 许可证

MIT
