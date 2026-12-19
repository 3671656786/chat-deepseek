# chat-demo

[English](README.en.md) | 简体中文

> **二次开发声明**：本项目基于 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT 协议）修改而来，已保留原作者版权声明 `Copyright (c) 2026 DeepSeek`，详见 [LICENSE](LICENSE)。本仓库为独立分支，与 DeepSeek 官方无关联，亦未获其背书。

基于 DeepSeek API 的静态聊天示例。无需应用后端，浏览器直接请求配置的 API 服务。

可以前往 [Releases](https://github.com/3671656786/chat-deepseek/releases) 下载压缩包，解压后双击 `index.html` 在本地使用，无需安装或构建。首次使用时，请在设置中填写 API Key。也可从源码自行构建，见下方「一键部署」。

## 运行

准备 Node.js 22.12+ 和 pnpm：

```sh
git clone https://github.com/3671656786/chat-deepseek.git
cd chat-deepseek
pnpm install
pnpm dev
```

打开 http://localhost:8090 。

生成静态产物：

```sh
pnpm build
```

产物位于 `dist/`，可部署到静态服务器，也可直接打开 `dist/index.html`。直接打开时，浏览器和 API 服务需允许 `file://` 页面的存储与跨域请求。

## 功能

- 多会话、自动标题、重命名与删除；编辑提问、重新生成和切换消息分支。
- 流式回答、深度思考、智能搜索、链接阅读与来源引用；支持停止和符合条件的继续生成。
- 附件上传、粘贴与拖拽，语音输入和回复朗读；移动端录音时输入框首行显示实时频谱。
- Markdown、代码高亮、KaTeX 公式和 Mermaid 图表。
- 简体中文与英文、浅色与深色主题、移动端布局、位置设置、历史导入导出。

## 数据

API Key 和设置保存在浏览器 localStorage，会话及附件原件保存在 IndexedDB，本地数据按浏览器用户配置和站点源（origin）隔离。发送对话、上传附件和使用语音功能时，相应内容会提交给配置的 API 服务。

设置中的历史导入导出使用 ZIP 格式。导入会在确认并校验成功后替换全部本地会话和附件；导出包含会话与本地可用的图片原件，不包含 API Key、设置或非图片附件原件。格式与保留范围见[历史导入导出](src/services/chat/history/README.md)。

设置 → 数据管理 → 删除所有对话，会在确认后清空全部本地会话、附件原件和未发送的草稿，停止正在生成的回复并回到新对话。API Key 和其他设置保留，已上传到 API 服务的文件不受影响。

## 一键部署（无需命令行）

不需要懂命令行？直接双击脚本，它会自动检查环境、安装依赖、构建并打包出可分发的 zip。脚本带**中文界面、每步进度状态与耗时、末尾汇总表**，失败时会明确停在出错步骤：

- **Windows**：双击 `deploy.bat`（中文输出由内置 Node 脚本渲染，兼容中文系统）
- **macOS / Linux**：在终端执行 `bash deploy.sh`（或 `chmod +x deploy.sh && ./deploy.sh`）

脚本完成后：

- `dist/`：构建好的静态站点
- `chat-deepseek-v<版本>-<日期>.zip`：可分发的压缩包，解压后双击 `index.html` 即可本地使用

脚本末尾会询问**是否立即启动本地服务**，输入 `y` 即自动打开浏览器预览。

脚本会自动安装 Node.js 之外的依赖（需先自行安装 [Node.js 22.12+](https://nodejs.org/)）；首次使用应用时需在设置中填入自己的 API Key。

## 本地启动（预览构建产物）

构建完成后，用内置的零依赖本地服务器预览 `dist/`：

| 方式 | 操作 |
| --- | --- |
| **一键脚本** | Windows 双击 `start.bat`；macOS / Linux 执行 `bash start.sh` |
| **手动命令** | 在项目根目录执行 `node scripts/serve.mjs` |

启动后浏览器自动打开 **http://localhost:4173**，按 `Ctrl+C` 停止服务。该服务用 Node 内置模块实现，无需额外安装依赖；端口可通过环境变量 `PORT` 修改（如 `PORT=5000 node scripts/serve.mjs`）。

> 说明：直接双击 `dist/index.html` 也能用，但部分浏览器会限制 `file://` 页面的本地存储与跨域请求；用本地服务器可避免这些问题。

## 开发

| 命令          | 用途                |
| ------------- | ------------------- |
| `pnpm dev`    | 启动开发服务器      |
| `pnpm build`  | 构建到 `dist/`      |
| `pnpm type`   | TypeScript 类型检查 |
| `pnpm lint`   | oxlint 检查         |
| `pnpm format` | oxfmt 格式化        |

[rspack.config.ts](rspack.config.ts) 默认连接 `https://api.deepseek.com`。`createConfig({ apiOrigin, devServer })` 支持自定义 API 地址和开发服务器代理。

聊天默认使用 `deepseek-flash`，通过 Anthropic 兼容的 Messages / Files API 通信；语音使用 ASR / TTS 接口。请求使用搜索、链接阅读、标题和 `latest_reminder` 等扩展，接入服务需支持相应能力。附件实际支持的格式以服务端校验为准。

```text
src/
  app/                 应用布局、主题与全局样式
  components/          聊天、设置、Markdown 等界面组件
  i18n/                中英文文案
  services/
    api/               API 请求、SSE 与协议类型
    chat/              会话、消息分支、本地存储与历史导入导出
    markdown/          Markdown 解析、代码高亮与图表
    speech/            录音与朗读
  utils/               通用工具
```

## 许可证

[MIT](LICENSE)。构建会将许可证复制到 `dist/LICENSE`，分发时请一并保留；第三方依赖遵循各自的许可证。
