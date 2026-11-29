# FuckTypora 完善度与 UI 优化建议

- 日期：2026-11-29
- 分支：`feat/inkstone-markdown-editor`
- 依据：全量代码审查（主进程 / 渲染层）、`npm test` 128 个测试全部通过、实际启动应用截取 11 张界面截图（浅色 / 深色、即时 / 源码 / 分栏、命令面板、专注模式、空状态）

## 一、总体评估

核心写作闭环已经完整，属于"能日常用的 0.1 版"，但离"敢放心当主力编辑器"还差一层。

- 设计规格（`docs/superpowers/specs/2026-11-19-inkstone-markdown-editor-design.md`）中的核心范围基本实现。
- 安全基线扎实：sandbox + contextIsolation、IPC sender 校验、外链 http/https 白名单、导航与新窗口拦截齐全。
- 短板集中在四块：**数据安全细节、大文档性能、图片工作流、即时模式与预览的一致性**。
- UI 的设计令牌体系完整规范，"丑"的根源是渲染缺陷 + 低对比配色 + 细节未打磨三层叠加，不需要推翻重来。

## 二、P0 — 数据安全（必须先修）

| # | 问题 | 位置 | 修复方向 |
|---|------|------|----------|
| 1 | 保存接口不校验 `content` 类型，传 `undefined` 会把空字符串写盘覆盖原文 | `src/main/file-service.js:281` | 加 `typeof content === 'string'` 断言，非法输入抛错 |
| 2 | 保存无覆盖保护：直接覆盖磁盘，不比对打开时的 mtime；规格 4.4 要求"保留内存版本后下次保存前再次确认"未实现 | `src/main/file-service.js:281-297` | 保存 payload 带 `expectedMtimeMs`，不匹配则拒绝并提示 |
| 3 | 打开文件无大小上限：先整读文件再 stat，几百 MB 的 `.txt` 会卡死 / 内存爆 | `src/main/file-service.js:253-257` | 先 stat，超限（如 10MB）提示用户 |

## 三、P1 — 正确性与性能

| # | 问题 | 位置 | 修复方向 |
|---|------|------|----------|
| 4 | 自动链接被误删：`/<[^>]*>/g` 剥掉一切尖括号内容，`<https://…>`、`<a@b.com>` 在预览和导出 HTML 中消失 | `src/renderer/preview.js:213` | 已有 `html:false` + DOMPurify 双保险，预清洗只针对危险协议 |
| 5 | 分栏预览每 160ms 全文重渲染 `innerHTML`；每张图每轮重发 resolveImage IPC；无语言代码块每次 `highlightAuto` 试遍所有语言 | `src/renderer/app.js:1005-1024`、`src/renderer/preview.js:75` | 块级增量更新、缓存图片解析、去掉 highlightAuto |
| 6 | 每次键入全文跑两遍 Unicode 正则数词 + Array.from 数字符，O(n) 无防抖 | `src/renderer/app.js:320-321`、`src/renderer/state.js:111-125` | 统计防抖或增量 |
| 7 | 即时模式 fence 判定每帧从第 1 行扫起；表格每次编辑全文重扫 | `src/renderer/instant-preview.js:414-420`、`175-184` | 用 StateField 增量维护 fence / 表格区间 |
| 8 | 大文档静默降级：超 5000 行 / 25 万字符即时渲染直接关闭，无任何提示 | `src/renderer/instant-preview.js:10-23, 441-449` | 状态栏 / 横幅告知用户 |
| 9 | 编码探测顺序 gb18030→big5：gb18030 几乎不抛错，Big5 繁体文件被误判出乱码 | `src/main/file-service.js:110-139` | big5 提前或加启发式判定 |
| 10 | 原子写无 fsync：临时文件写完直接 rename，断电可能留空文件 | `src/main/file-service.js:147-169` | rename 前 fsync |
| 11 | 渲染进程崩溃无处理：无 `render-process-gone` / `unresponsive` 监听，崩溃后白窗 | `src/main/index.js:106-152` | 监听并提示重载 |
| 12 | CSP 允许远程图片（`img-src http: https:`），与"完全离线"宣称矛盾，打开文档即向外部发请求 | `src/renderer/index.html:7` | 默认拦远程图，点击后加载 |
| 13 | `resolveImage` 对 `file:` / `data:` 原样放行 | `src/main/file-service.js:429` | `file:` 也走扩展名 / 存在性校验 |

## 四、P2 — 功能缺口（对照 Typora 体验）

- **图片粘贴 / 拖入保存**：全项目无 paste 处理，drop 只用于打开文件（`src/renderer/app.js:1823-1830`）。Typora 核心体验里最大的缺失。
- **任务列表不能点击勾选**：即时模式是纯文本符号（`src/renderer/instant-preview.js:386-389`），预览 checkbox 为 `disabled`（`src/renderer/preview.js:61`）。
- **文内锚点跳转失效**：预览标题没有 id，`#锚点` 链接被一律送去外部浏览器（`src/renderer/app.js:1666-1675`、`src/renderer/outline.js:17-73`）。
- **即时模式语法覆盖不全**：inline 只认 `*` / `**` 且禁跨行，`_斜体_`、`==高亮==`、脚注不渲染，与分栏预览效果不一致（`src/renderer/instant-preview.js:317-374`）。
- **无偏好设置**：字体 / 字号 / 行宽只有 CSS 默认值（`src/renderer/editor.js:25-37`）；无多标签 / 多窗口。
- **导出 HTML 代码块无高亮配色**（`src/renderer/app.js:1347-1360`）。

## 五、P3 — 打磨与工程化

- 命令面板无 ↑↓ 导航，Enter 只执行第一项（`src/renderer/app.js:1797-1802`）。
- 多条恢复草稿只能逐条点第一份，无列表选择（`src/renderer/app.js:1407-1469`）；失效草稿永久堆积，无清理与单条大小上限（`src/main/recovery-service.js:45-61`）。
- 打字机模式对鼠标点击也强制滚到中央，易跳动；建议仅键入时触发（`src/renderer/app.js:409-413`）。
- `insertLink` 两分支 selection 完全相同，死代码（`src/renderer/commands.js:62-64`）。
- `app.js` 1915 行集模板、滚动同步、恢复、轮询、面板于一身，建议拆出 scroll-sync、recovery-ui、palette 模块。
- Electron 35 已出官方支持窗口（只维护最近 3 个大版本），需升级并回归。
- IPC 层零测试：sender 校验、export-html、convert-utf8 通道均无测试（`src/main/ipc.js`）。
- 无代码签名：SmartScreen 会拦便携版 / 安装版；正式分发前需签名。
- 生产 CSP 仍带 dev HMR 的 `ws://localhost:*`（`src/renderer/index.html:7`），应按构建环境注入。
- 无自动更新机制，视分发需求补 electron-updater。
- `build/installer.nsh` 删 UserChoice 是有意识权衡且注释充分、卸载只撤自己的写入，做法可接受。

## 六、UI 专项（基于实际运行截图）

### 6.1 让界面显"破"的渲染缺陷（最影响观感，先修）

1. **嵌套列表在即时模式丢失缩进**：子项与父项完全同级，而分栏预览缩进正常。整篇文档的层级感塌掉。
2. **分隔线不渲染**：`---` 在即时模式显示为字面三个横杠（光标不在该行时亦如此）。
3. **恢复横幅悬浮遮挡正文**：`src/renderer/styles.css:1074-1083` 用 `position: absolute` 浮在内容上，滚动后代码块首行、源码模式第 1 行、分栏预览标题都被盖住。横幅应占布局空间或给内容加顶部留白。
4. **任务列表是纯文本符号**，不能点击勾选（同 P2）。

### 6.2 视觉执行问题

5. **米黄叠米黄，对比度不足**：浅色 canvas `#f4eee3`、workspace `#fbf8f1`、sidebar `#f0e9dd` 三个几乎同色的暖灰，边框 `#ded3c4` 极淡，chrome 糊成一片"泛黄旧纸"；强调色 `#95561a` 偏浊棕，琥珀的点睛作用没出来。
6. **状态栏字号 10px**（实测计算值）、行号 11px，150% 缩放下依然吃力。
7. **源码模式用衬线正文字体**：Georgia / 宋体排 Markdown 源码像书稿不像编辑器；`--font-mono` 令牌存在却只给了行号和代码块。
8. **图标不可识别**：打字机图标像铃铛，专注 / 命令面板图标含义不明，四个裸图标无文字。
9. **侧栏粗糙**：两个全宽描边大按钮占掉顶部；最近文档同名条目无法区分（缺父目录路径）。
10. **分栏分隔条是约 14px 的米色粗带**，笨重。
11. **空状态一片空白**：新建文档后无占位提示、快捷键引导或模板入口。
12. **命令面板无选中高亮、无 ↑↓ 导航**，平铺一列；无快捷键的命令显示"命令面板"徽章，语义误导。
13. **专注模式不隐藏恢复横幅**，禅意被打断。
14. **行内代码芯片跨行断开**：背景色块在换行处裂成两截，观感差。

### 6.3 UI 改进三轮计划

**第一轮（bug 级，约半天）**：修 6.1 的 1-4 项。这些不是审美问题，是"看起来坏了"。

**第二轮（视觉调优，约一天）**：

- 拉开 chrome 层次：workspace 提亮到近白暖色（如 `#fdfcf9`），sidebar 保持微暗但边框加深一档；强调色提饱和（`#b45309` 一类），统一用于激活态、链接、焦点环。
- 状态栏 12px、行号 12px；源码模式切等宽字体 14px/1.6。
- 分隔条改 1px 线 + 8px 透明热区，hover 显示强调色。
- 侧栏按钮改紧凑 ghost 行；最近文档加父目录灰字。
- 空状态加居中占位文案 + 三四个快捷键提示。
- 命令面板加选中态、↑↓ / Enter、分组标题，去掉误导徽章。

**第三轮（品牌与打磨）**：换原创图标（Inkstone 改造正好在做）、专注模式隐藏横幅、行内代码跨行芯片处理。

## 七、建议实施顺序

1. **P0 三项**（半天量级）——数据安全是底线。
2. **UI 第一轮 + 图片粘贴 / 任务列表勾选 / 锚点跳转**——核心体验与观感。
3. **大文档性能（P1 的 5-8 项）+ UI 第二轮**。
4. 其余打磨与工程化（P3、UI 第三轮）。

注意：当前分支有 30 个文件约 2200 行未提交改动（Inkstone 品牌改造进行中），建议先收尾提交这批工作，再开优化分支，避免混在一起。

## 附：验证方式

- 测试：`npm test`（15 个文件、128 个用例，审查时全部通过）。
- 界面：构建后以 `--remote-debugging-port` 启动 Electron，通过 CDP 驱动切换主题 / 视图并截图（浅色 / 深色即时、分栏、源码、大纲、命令面板、专注、空状态、文档底部共 11 张）。该驱动脚本可固化为项目技能，供以后每次改 UI 做截图回归。