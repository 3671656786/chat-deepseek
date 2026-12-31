# 外置登录与云端保存 · 对接说明

> 面向另一个项目的 API 开发人员。本文档说明 `chat-deepseek` 当前的账号与云端保存实现状态、预留接口，以及对接所需协议。

## 一、当前状态（重要）

| 能力 | 状态 | 位置 |
| --- | --- | --- |
| 登录 / 注册 / JWT 鉴权 | **已实现（本地账号）** | `server/auth.mjs`、`server/data/users.json` |
| 登录界面与「未登录禁用云端保存」门控 | **已实现** | `src/components/settings/AccountSettings.tsx` |
| `/api/cloud/*` 鉴权路由骨架 | **已实现，未接存储** | `server/index.mjs` |
| 云端保存实际存储 | **预留，未实现**（返回 `501 CLOUD_NOT_CONFIGURED`） | `server/store.mjs` |
| 外置登录（对接你们项目的账号体系） | **预留，未实现** | 替换 `server/auth.mjs` 或在 `/api/auth/*` 内转发 |

**结论**：目前是「本地账号可用 + 云同步接口占位」。账号与云端存储都可以替换成你们项目的 API，前端只需极小改动或零改动。

## 二、现有账号接口（可保持兼容）

后端默认地址 `http://localhost:3000`，端口可用 `PORT` 环境变量修改。

### POST /api/auth/register
请求：`{ "username": "abc", "password": "123456" }`
校验：用户名 3-32 位 `[a-zA-Z0-9_-]`，密码 6-128 位。
响应 `201`：`{ "user": { "id": "usr_xxx", "username": "abc" }, "token": "<JWT>" }`
失败 `400`：`{ "error": { "message": "用户名已存在" } }`

### POST /api/auth/login
请求：`{ "username": "abc", "password": "123456" }`
响应 `200`：同上；失败 `401`：`{ "error": { "message": "用户名或密码错误" } }`

### GET /api/auth/me
请求头：`Authorization: Bearer <JWT>`
响应 `200`：`{ "user": { "id": "usr_xxx", "username": "abc", "createdAt": 1798733807631 } }`
未登录 `401`：`{ "error": { "message": "请先登录" } }`

**JWT 格式**（HS256，密钥在 `server/data/.secret`）：
- Header：`{ "alg": "HS256", "typ": "JWT" }`
- Payload：`{ "sub": "<userId>", "iat": <ms>, "exp": <ms> }`（有效期 7 天，时间戳为毫秒）

前端把 `token` 和 `user` 存 localStorage（`chat-demo:account-token` / `chat-demo:account-user`），所有后续请求带 `Authorization: Bearer <token>`。

## 三、云端保存预留接口

### /api/cloud/*
`server/index.mjs` 对所有 `/api/cloud/**` 做统一处理：

1. 校验 JWT；无有效 token 直接返回 `401`。
2. 若未注入云存储适配器，返回 `501 CLOUD_NOT_CONFIGURED`。
3. 已注入则调用适配器 `handle()`，并把返回值作为 JSON 响应体返回。

传给适配器的参数对象：

```js
{
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: '/sessions' 或 '/sessions/<id>',   // 已去掉 /api/cloud 前缀
  query: URLSearchParams,                  // 查询参数
  userId: '<JWT sub>',                     // 已鉴权的当前用户 ID
  body: object | null                      // JSON 请求体（GET/DELETE 为 null）
}
```

### 注入方式

在 `server/store.mjs` 提供 `setCloudStore(adapter)`，在 `server/index.mjs` 启动监听前调用：

```js
import { setCloudStore } from './store.mjs'

setCloudStore({
  async handle({ method, path, query, userId, body }) {
    // 在此转发到另一个项目的 API，例如：
    // const res = await fetch(`${CLOUD_API_BASE}/users/${userId}${path}`, { method, ... })
    // return await res.json()
    return { ok: true }
  },
})
```

`server/config.mjs` 已预留环境变量 `CLOUD_API_BASE_URL`，可作为外部 API 基地址。

## 四、统一会话格式（跨模型兼容）

云端保存与本地 IndexedDB 使用同一套规范格式，保证换模型后仍能继续对话：

```json
{
  "schemaVersion": 1,
  "id": "sess_xxx",
  "title": "新对话",
  "createdAt": 1798733800000,
  "updatedAt": 1798733900000,
  "messages": [
    {
      "id": "msg_xxx",
      "role": "user",
      "content": "你好",
      "createdAt": 1798733801000
    },
    {
      "id": "msg_yyy",
      "role": "assistant",
      "model": "deepseek-flash",
      "provider": "deepseek",
      "blocks": [{ "type": "text", "text": "你好！" }],
      "status": "done",
      "createdAt": 1798733802000
    }
  ]
}
```

字段说明：
- `role`：`user` | `assistant`
- `model` / `provider`（assistant 消息）：记录生成时使用的模型与接入模板，便于后续切换模型重放或续写
- `blocks`：内容块数组，类型包括 `text`、`thinking`、以及服务端工具调用块；与前端 `src/services/chat/types.ts` 的 `ReplyBlock` 对齐
- 分支关系可选字段：`parentId`、`selectedChildId`

## 五、两种对接方案

### 方案 A：只接云端保存（账号仍用本项目本地账号，最简单）
1. 对方提供会话 CRUD API，按 `userId` 隔离数据。
2. 在 `server/index.mjs` 中调用 `setCloudStore()` 转发 `/api/cloud/*`。
3. 前端把设置里的「云端保存」按钮从提示改为实际开关，调用 `GET/PUT /api/cloud/sessions`。

### 方案 B：外置登录 + 云端保存一起接（推荐统一账号）
1. 对方提供 `/login`、`/register`、`/verify` 三个接口，返回统一的用户 ID 与 token。
2. 本项目修改 `server/auth.mjs`：
   - `register()` / `login()` 改为转发到对方 API；
   - `verifyToken()` 改为调用对方 `/verify`（或校验对方 JWT 公钥）；
   - 保证解析出的 `userId` 与对方云端数据的用户 ID 一致。
3. 同上注入 `setCloudStore()`。
4. 前端零改动——仍调用 `/api/auth/login`、`/api/auth/register`、`/api/auth/me` 并保存返回的 token/user。

## 六、需要对方提供的信息

- 登录 / 注册 / Token 校验接口的地址、请求与响应格式（方案 B）
- Token 形式（JWT 签名算法与密钥/公钥，或 opaque token + 校验接口）
- 用户 ID 字段名称与类型
- 云端会话存储接口（列表、保存、删除）与是否接受上述统一会话格式
- 鉴权头字段名（本项目默认 `Authorization: Bearer <token>`）

## 七、相关源码索引

| 文件 | 职责 |
| --- | --- |
| `server/auth.mjs` | 注册 / 登录 / JWT 签发与校验（外置登录替换点） |
| `server/store.mjs` | `setCloudStore()` 适配器接口、统一格式说明 |
| `server/index.mjs` | `/api/auth/*` 与 `/api/cloud/*` 路由，`handleApi()` |
| `server/config.mjs` | `CLOUD_API_BASE_URL`、`AUTH_SECRET`、`PORT` |
| `src/services/account.ts` | 前端登录 / 注册 / 云端会话调用 |
| `src/services/chat/types.ts` | 会话与消息块类型定义 |
