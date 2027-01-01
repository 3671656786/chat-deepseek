# chat-demo

English | [简体中文](README.md)

> **Fork notice**: This project is a modified version of [deepseek-ai/chat-demo](https://github.com/deepseek-ai/chat-demo), licensed under the MIT License. Original copyright (c) 2026 DeepSeek is retained in [LICENSE](LICENSE). This is an independent fork and is not affiliated with or endorsed by DeepSeek.

A static chat demo powered by the DeepSeek API. No application backend is required: the browser connects directly to the configured API service.

Download the archive from [Releases](https://github.com/3671656786/chat-deepseek/releases), extract it, and double-click `index.html` to use it locally without installation or a build. Enter your API key in Settings before your first chat. You can also build from source, see One-click deploy below.

## Getting started

Install Node.js 22.12+ and pnpm, then run:

```sh
git clone https://github.com/3671656786/chat-deepseek.git
cd chat-deepseek
pnpm install
pnpm dev
```

Open http://localhost:8090.

To build the static site:

```sh
pnpm build
```

The output is written to `dist/`. Deploy it to a static web server or open `dist/index.html` directly. Opening the file directly requires browser support for storage on `file://` pages and an API service that permits their cross-origin requests.

## Features

- Multiple conversations with automatic titles, renaming, and deletion; edit prompts, regenerate replies, and switch between message branches.
- Streaming replies, deep thinking, smart search, link reading, and source citations; stop generation or continue eligible replies.
- Upload, paste, or drag and drop attachments; use voice input and read replies aloud. A live audio spectrum appears in the first row of the input area while recording on mobile.
- Markdown, syntax highlighting, KaTeX math, and Mermaid diagrams.
- Simplified Chinese and English, light and dark themes, mobile layouts, location settings, and chat history import and export.

## Data and storage

Your API key and settings are stored in the browser's localStorage. Conversations and original attachments are stored in IndexedDB. Local data is isolated by browser profile and site origin. Sending messages, uploading attachments, and using speech features sends the relevant content to the configured API service.

History import and export in Settings use ZIP archives. After confirmation and successful validation, importing replaces all local conversations and attachments. Exports include conversations and locally available original images, but exclude API keys, settings, and original non-image attachments. See the [history import/export documentation (Chinese)](src/services/chat/history/README.md) for the archive format and preservation details.

Settings → Data → Delete all chats clears all local conversations, original attachments, and unsent drafts after confirmation. It stops ongoing replies and returns to a new chat. Your API key and settings are preserved; files already uploaded to the API service are not deleted.

## One-click deploy (no command line needed)

Not comfortable with the terminal? Just run the script: it checks the environment, installs dependencies, builds, and produces a ready-to-share zip.

- **Windows**: double-click `deploy.bat`
- **macOS / Linux**: run `bash deploy.sh` (or `chmod +x deploy.sh && ./deploy.sh`)

When it finishes:

- `dist/`: the built static site
- `chat-deepseek-v<version>-<date>.zip`: a ready-to-share archive; unzip and double-click `index.html` to run locally

The script asks **whether to start the local server right away** — answer `y` to open the browser preview automatically.

The script installs everything except Node.js itself (install [Node.js 22.12+](https://nodejs.org/) first). Enter your own API key in Settings on first use.

## Run locally (with backend)

Start the zero-dependency backend, which serves both `dist/` and `/api/*`:

| Option | Action |
| --- | --- |
| **One-click script** | Windows: double-click `start.bat`; macOS / Linux: run `bash start.sh` |
| **Manual command** | Run `node server/index.mjs` from the project root |

The browser opens **http://localhost:3000** automatically; press `Ctrl+C` to stop. Change the port with `PORT` (e.g. `PORT=5000 node server/index.mjs`). For static-only preview, use `node scripts/serve.mjs` (port 4173).

## Auto update / download / build (recommended)

Cross-platform scripts modeled after ParseFlow: pull updates → install deps → build → restart service in one step.

| Action | Windows | macOS / Linux |
| --- | --- | --- |
| Auto update & start | double-click `auto.bat` | `curl -fsSL https://raw.githubusercontent.com/3671656786/chat-deepseek/main/auto.sh \| bash` (installs to `~/chat-deepseek`) |
| Register PM2 & startup | double-click `pm2-register.bat` | `curl -fsSL https://raw.githubusercontent.com/3671656786/chat-deepseek/main/pm2-register.sh \| bash` |
| Run local script | `auto.bat` | `bash auto.sh` / `bash pm2-register.sh` |
| Other commands | `node scripts/auto.mjs <cmd>` | same |

Commands: `install` / `update`, `start`, `stop`, `restart`, `status`, `pm2`.

Safety design: `server/data/` (accounts, secret, logs) and `.env` are gitignored and never overwritten; local edits to tracked source files are backed up to `server/data/local-backup-<timestamp>/` before restoring and continuing the update (set `AUTO_UPDATE_KEEP_LOCAL=1` to skip instead); clones use full history (no `--depth=1`); GitHub failures fall back to `gh-proxy.com`, dependency installs fall back to npmmirror; PM2 is used via `ecosystem.config.cjs` when available, with `/api/health` verification after restart.

## Backend & model providers

The backend in `server/` uses only Node built-ins:

- **Custom APIs**: Settings → Model API lets you pick a preset (DeepSeek / OpenAI / Anthropic / custom OpenAI-compatible / custom Anthropic-compatible) or enter a custom base URL, protocol, and model name. The API key stays in Settings → Data and is passed via `X-Provider-Config`, never persisted on the server.
- **Model management & quick switching**: Settings → Models lets you add third-party providers from a built-in catalog (20+) or declare a custom API (Provider ID, protocol, base URL, key, model list), with edit/delete. The input area includes a model picker and reasoning effort selector (Low / High / Max).
- **Session stats & token usage**: A status bar below the input shows turns/steps, TPS, total tokens, cache-hit rate and context usage; click to open the Session stats / Token usage popovers.
- **Guest gating**: Without signing in, only basic chat features are available; sharing and cloud sync controls are disabled and protected endpoints return 401.
- **Cross-model compatibility**:  The gateway converts OpenAI / Anthropic upstreams into the app's existing Anthropic SSE event format. Sessions use a canonical format (`schemaVersion: 1`), so switching models keeps the conversation usable.
- **Accounts & cloud sync**: Settings → Account & Cloud provides sign-up / sign-in (JWT). `/api/cloud/*` is auth-protected; users are stored in `server/data/users.json` (gitignored).
- **ParseFlow sign-in & cloud sync (implemented)**: With `AUTH_MODE=parseflow`, accounts and cloud storage integrate with [ParseFlow](https://api.xiaoqirui.top/). Register there, create a confidential client under Admin → External Apps, and put the issued `client_id` / `client_secret` in local `.env` (see [.env.example](.env.example) and the [setup example](examples/parseflow-env.md)). The secret stays server-side only.
  - Local sign-up is disabled in PF mode (`/api/auth/register` returns 403 and the UI hides the sign-up button; register & bind on PF first). Password login forwards to PF; **device authorization (passwordless)** is also available (show `user_code`, user confirms in PF User Center, app exchanges credentials + `apiKey`).
  - Cloud sessions are stored on **this server** under `server/data/users/homes/<userId>/cloud/chat-deepseek/<YYYY-MM>/` (canonical `schemaVersion: 1`, 10MB/user including conversations and cloud config, shown separately); PF only handles authentication. API keys and custom model settings can optionally be saved encrypted (AES-256-GCM) to the cloud for cross-device restore. API keys and custom model settings can optionally be saved encrypted (AES-256-GCM) to the cloud for cross-device restore. Each upload verifies the token (cached 60 seconds; failures return 401 and prompt re-sign-in). Sessions upload incrementally on save, backfill on first enable, and pull every 15 seconds / on window focus for cross-device sync. Sessions upload incrementally on save, backfill on first enable, and pull every 15 seconds / on window focus for cross-device sync.
  - Includes **usage details** (official-style modal with total cost, cache hit/miss/output unit prices, tokens and amounts) and **conversation sharing** (click Share in the top-right or on the last assistant message → `/share/<id>` read-only page styled like the official web app; view active shares and revoke them under Settings → Account & Cloud; stored in `server/data/shares.json`, max 10 active shares per user, 7-day expiry).
  - Top-left **conversation search** popover (recent chats, title filter, keyboard navigation), a **scroll-to-latest** button during streaming, and cloud usage displayed to 0.01 MB.
  - Default `AUTH_MODE=local` keeps local accounts; unconfigured `/api/cloud/*` returns `501 CLOUD_NOT_CONFIGURED`.
  - Verify with `node scripts/test-pf-integration.mjs`; full protocol in [CLOUD_INTEGRATION.md](CLOUD_INTEGRATION.md).

> Static-only mode: build with `createConfig({ apiOrigin: 'https://api.deepseek.com' })` and deploy `dist/`; accounts and cloud sync are unavailable in this mode.

## Development

| Command       | Description                  |
| ------------- | ---------------------------- |
| `pnpm dev`    | Start the development server |
| `pnpm build`  | Build into `dist/`           |
| `pnpm type`   | Run TypeScript type checks   |
| `pnpm lint`   | Lint with oxlint             |
| `pnpm format` | Format with oxfmt            |

[rspack.config.ts](rspack.config.ts) uses `https://api.deepseek.com` by default. Use `createConfig({ apiOrigin, devServer })` to customize the API origin and development server proxy.

Chat uses `deepseek-flash` by default through Anthropic-compatible Messages / Files APIs. Speech features use ASR / TTS endpoints. Requests include extensions for search, link reading, titles, and `latest_reminder`, so the configured service must support the corresponding capabilities. Supported attachment formats are determined by server-side validation.

```text
src/
  app/                 Application layout, themes, and global styles
  components/          Chat, settings, Markdown, and other UI components
  i18n/                English and Chinese translations
  services/
    api/               API requests, SSE, and protocol types
    chat/              Conversations, message branches, storage, and history import/export
    markdown/          Markdown parsing, syntax highlighting, and diagrams
    speech/            Audio recording and read-aloud playback
  utils/               Shared utilities
```

## License

[MIT](LICENSE). The build copies the license to `dist/LICENSE`; include it when distributing the app. Third-party dependencies are subject to their own licenses.
