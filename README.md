# chat-demo

[English](README.en.md) | 简体中文

> **二次开发声明**：本项目基于 [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT 协议）修改而来，已保留原作者版权声明 `Copyright (c) 2026 DeepSeek`，详见 [LICENSE](LICENSE)。本仓库为独立分支，与 DeepSeek 官方无关联，亦未获其背书。

基于 DeepSeek API 的聊天应用，附带零依赖 Node 后端（静态托管 + 网关 + 账号 + 云端同步）。**必须登录后使用**：API Key 与模型配置仅加密保存在服务端账号云端，不写入浏览器本地。

可以前往 [Releases](https://github.com/3671656786/chat-deepseek/releases) 下载压缩包，或从源码构建（见下方「一键部署」）。完整功能需由 `server/index.mjs` 提供后端服务（见「本地启动（含后端）」）；首次登录后在设置中填写 API Key。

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

API Key、模型与对话偏好按账号 AES-256-GCM 加密保存在服务端云端配置（`server/data/cloud-configs.json`），不写入浏览器 localStorage；浏览器仅保存登录 token 与非敏感设备偏好。会话及附件原件按账号使用独立 IndexedDB（`chat-demo-u-<userId>`）物理隔离，退出登录会清空本机全部对话、附件与草稿，切换账号不会串数据。云端同步默认开启：会话流式下载/上传带对话数进度，超 50MB 提示清理。

设置中的历史导入导出使用 ZIP 格式。导入会在确认并校验成功后替换全部本地会话和附件；导出包含会话与本地可用的图片原件，不包含 API Key、设置或非图片附件原件。格式与保留范围见[历史导入导出](src/services/chat/history/README.md)。

设置 → 数据管理 → 删除所有对话，会在确认后清空当前账号在本机的全部会话、附件原件和未发送的草稿，并同步删除云端会话；已上传到 API 服务的文件不受影响。

## 一键部署（无需命令行）

不需要懂命令行？直接双击脚本，它会自动检查环境、安装依赖、构建并打包出可分发的 zip。脚本带**中文界面、每步进度状态与耗时、末尾汇总表**，失败时会明确停在出错步骤：

- **Windows**：双击 `deploy.bat`（中文输出由内置 Node 脚本渲染，兼容中文系统）
- **macOS / Linux**：在终端执行 `bash deploy.sh`（或 `chmod +x deploy.sh && ./deploy.sh`）

脚本完成后：

- `dist/`：构建好的静态站点
- `chat-deepseek-v<版本>-<日期>.zip`：前端静态产物压缩包（需配合 `server/` 后端运行）

脚本末尾会询问**是否立即启动本地服务**，输入 `y` 即自动打开浏览器预览。

脚本会自动安装 Node.js 之外的依赖（需先自行安装 [Node.js 22.12+](https://nodejs.org/)）；首次使用应用时需在设置中填入自己的 API Key。

## 本地启动（含后端）

构建完成后，启动零依赖后端服务（同时托管 `dist/` 与 `/api/*`）：

| 方式 | 操作 |
| --- | --- |
| **一键脚本** | Windows 双击 `start.bat`；macOS / Linux 执行 `bash start.sh` |
| **手动命令** | 在项目根目录执行 `node server/index.mjs` |

启动后浏览器自动打开 **http://localhost:3000**，按 `Ctrl+C` 停止。端口可用 `PORT` 环境变量修改（如 `PORT=5000 node server/index.mjs`）。纯静态预览仍可用 `node scripts/serve.mjs`（默认 4173）。

## 自动更新 / 下载 / 构建（推荐）

仿照 ParseFlow 的双端自动脚本，一键完成「拉取更新 → 安装依赖 → 构建 → 重启服务」：

| 操作 | Windows | macOS / Linux |
| --- | --- | --- |
| 自动更新并启动 | 双击 `auto.bat` | `curl -fsSL https://raw.githubusercontent.com/3671656786/chat-deepseek/main/auto.sh \| bash`（默认装到 `~/chat-deepseek`） |
| 注册 PM2 托管与开机自启 | 双击 `pm2-register.bat` | `curl -fsSL https://raw.githubusercontent.com/3671656786/chat-deepseek/main/pm2-register.sh \| bash` |
| 本地脚本运行 | `auto.bat` | `bash auto.sh` / `bash pm2-register.sh` |
| 其他命令 | `node scripts/auto.mjs <命令>` | 同左 |

可用命令：`install` / `update`（完整流程）、`start`、`stop`、`restart`、`status`、`pm2`（PM2 注册）。

安全与稳定设计：

- **数据目录不覆盖**：`server/data/`（账号、密钥、日志）与 `.env` 已 gitignore，脚本永不删除或覆盖；若 tracked 源码有本地未提交改动，会先备份到 `server/data/local-backup-<时间>/` 再还原并继续更新（设 `AUTO_UPDATE_KEEP_LOCAL=1` 可改为跳过覆盖）。
- **完整历史克隆**：不用 `--depth=1`，避免后续 push 缺少对象；明确合并 `origin/main`，不 `reset --hard`。
- **下载源回退**：GitHub 直连失败自动切 `gh-proxy.com`；依赖安装失败自动切 npmmirror 镜像。
- **PM2 支持**：有 PM2 时通过 `ecosystem.config.cjs` 启动并 `pm2 save`，无 PM2 时回退内置后台进程；重启前等待端口释放，启动后以 `/api/health` 校验。

## 后端与模型接入

后端位于 `server/`，仅使用 Node 内置模块，无需额外依赖：

- **模型管理与快捷切换**：侧边栏顶部为纯文本 `API-chat`；设置 →「模型」（仅使用官方 API model ID `deepseek-flash` / `deepseek-v4-pro`）可添加第三方模型提供商（内置目录 20+ 家）或自定义模型 API（Provider ID / 协议 / 地址 / Key / 模型列表），编辑与删除；输入区上方提供模型快捷切换与推理等级（Low / High / Max）选择。Key 与模型配置自动加密保存到当前账号云端；网关必须先登录，按 token 读取该用户的云端配置，客户端只传 `X-Provider-Id`，无法注入任意 Key 或上游地址。
- **会话统计与 Token 用量**：输入框下方状态条展示轮次/步数、TPS、总 token、缓存命中率与上下文占比，点击可展开「会话统计」「Token 用量」浮层。
- **强制登录门禁**：未登录只显示官方风格登录页，无法访问对话、设置与 API Key；退出登录清空本机数据，账号切换零残留。
- **跨模型兼容**：后端网关把 OpenAI / Anthropic 两类上游统一转换为前端现有的 Anthropic SSE 事件流；会话以统一格式（`schemaVersion: 1`）保存，切换模型后可继续对话。
- **账号与云端保存（始终开启、不可关闭）**：支持本地账号（JWT，`server/data/users.json`）或 ParseFlow 账号；`/api/cloud/*` 与网关全部鉴权。同步采用增量策略：启动/手动同步走 SSE 流式下载（`GET /api/cloud/sessions?stream=1`）并仅上传比云端新的会话，定时轮询走轻量清单接口（`/api/cloud/sessions/manifest`），界面实时显示「下载/上传 n / 总数」进度条；达到 50MB 上限返回 `QUOTA_EXCEEDED` 并引导清理。
- **ParseFlow 登录与云端保存（已实现）**：在 `AUTH_MODE=parseflow` 下，账号与云端保存均对接 [ParseFlow](https://api.xiaoqirui.top/)：前往该站注册账号并在管理后台「外部应用」创建机密客户端，把签发的 `client_id` / `client_secret` 填入本地 `.env`（见 [.env.example](.env.example) 与 [配置示例](examples/parseflow-env.md)）。`client_secret` 只存服务端，绝不入库或进前端。
  - 切换 PF 模式后**不再支持本地注册**（`/api/auth/register` 返回 403，前端隐藏「注册」按钮，须先前往 PF 注册并绑定）；账号密码登录转发 PF，另支持**设备授权免密登录**（展示 `user_code` → 用户在 PF 用户中心确认 → 自动换取凭据与 `apiKey`）。
  - 云端会话保存在**本站服务器** `server/data/users/homes/<userId>/cloud/chat-deepseek/<YYYY-MM>/`（物理与身份隔离，与 `users.json`、`.secret`、`shares.json` 完全分离；统一 `schemaVersion: 1` 格式，上限 50MB/号），PF 仅负责账号鉴权；API Key 与自定义模型配置自动 AES-256-GCM 加密保存在云端，跨设备登录自动恢复；每次请求校验 token（结果缓存 60 秒，失败即 401 拒绝并提示重登）。
  - 支持**用量明细**（仿官方弹窗，展示总金额与缓存命中/未命中/输出单价、用量、金额）与**对话分享**（右上角或最后一条消息操作区点击分享 → 生成 `/share/<id>` 官方风格分享页，访客可输入消息**导入该对话并接着聊**；设置 →「账号与云端」可查看已分享对话并取消分享；分享存 `server/data/shares.json`，每用户最多 10 个活跃分享，7 天过期）。
  - 附件点击可**内嵌预览**（文本/PDF/图片）并下载；左上角提供**历史对话搜索**浮层（最近会话、标题过滤、键盘上下选择），AI 流式输出时上滑可点击**回到最新消息**按钮；云端存储容量精确到 0.01 MB（上限 50MB/号，含对话与云端配置，界面分别标明对话/数据占用）。
  - 默认 `AUTH_MODE=local` 为本站账号模式，同样启用全部云端保存与同步能力；未配置 PF 时仅 PF 相关接口不可用。
  - 验收：`node scripts/test-pf-integration.mjs`。完整协议见 [CLOUD_INTEGRATION.md](CLOUD_INTEGRATION.md)。

> 说明：由于强制登录且网关仅从服务端读取密钥，应用必须与 `server/` 后端一同运行；纯静态部署仅能查看登录页，无法对话。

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
