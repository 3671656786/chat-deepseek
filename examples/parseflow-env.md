# ParseFlow 外置登录与云端保存 · 配置示例

## 1. 获取 ParseFlow 凭据

1. 打开 https://api.xiaoqirui.top/ 注册并登录
2. 进入管理后台 →「外部应用」→ 创建应用
3. 应用类型选 **机密客户端**（本项目有后端网关），填写应用名（如 `chat-deepseek`）
4. 复制签发的 `client_id` 与 `client_secret`（**secret 仅创建时显示一次**，请立即保存）

## 2. 配置本地 `.env`

```sh
cp .env.example .env
```

编辑 `.env`（`PARSEFLOW_CLIENT_SECRET` 从本地 `.env` 读取，绝不入库）：

```ini
PORT=3000
HOST=127.0.0.1
AUTH_MODE=parseflow
PARSEFLOW_API_BASE=https://api.xiaoqirui.top
PARSEFLOW_CLIENT_ID=cli_你的client_id
PARSEFLOW_CLIENT_SECRET=eas_你的client_secret
```

启动服务：

```sh
node server/index.mjs
# 或一键部署：双击 auto.bat / bash auto.sh
```

验证配置：

```sh
curl http://localhost:3000/api/auth/config
# {"authMode":"parseflow","parseflowEnabled":true,"signupUrl":"https://api.xiaoqirui.top/","deviceAuthEnabled":true}
curl http://localhost:3000/api/health
# {"ok":true,"cloudConfigured":true,"authMode":"parseflow","defaultTemplate":"deepseek"}
```

## 3. 用户使用流程

- 网站 → 设置 →「账号与云端」：显示「使用 ParseFlow 账号」及「前往 api.xiaoqirui.top 注册并绑定」链接
- **切换为 ParseFlow 模式后不再支持本地注册**：`/api/auth/register` 返回 `403`，前端隐藏「注册」按钮；用户需先在 ParseFlow 注册并绑定外部应用，再回到本站登录
- 账号密码登录：直接转发 ParseFlow `/api/auth/login`
- 免密设备授权登录：点「设备授权登录」→ 显示 `user_code` 与授权页链接 → 用户在 ParseFlow 用户中心「外部登录授权」输入确认 → 自动完成登录
- 登录后点「云端保存」验证连通性；会话以 `schemaVersion: 1` 统一格式保存在**本站** `server/data/cloud/<userId>/`，上限 100MB/号，不再受 PF 5MB 配额限制
- 侧边栏点「选择对话」→ 勾选 → 「创建分享链接」；分享记录存 `server/data/shares.json`，每用户最多 10 个活跃分享，7 天过期

## 4. 接口联调示例

```sh
# 登录（返回 PF opaque token）
curl -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"你的账号","password":"你的密码"}'

# 用返回的 token 写入云端会话
curl -X PUT http://localhost:3000/api/cloud/sessions/sess_demo \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <token>' \
  -d '{"schemaVersion":1,"id":"sess_demo","title":"测试","messages":[]}'

# 拉取列表
curl http://localhost:3000/api/cloud/sessions -H 'Authorization: Bearer <token>'

# 设备授权：发起 → 展示 user_code → 轮询
curl -X POST http://localhost:3000/api/pf-auth/start \
  -H 'Content-Type: application/json' -d '{"deviceName":"chat-deepseek @ windows"}'
curl -X POST 'http://localhost:3000/api/pf-auth/wait?device=<deviceCode>'
```

## 5. 自动化验收

```sh
node scripts/test-pf-integration.mjs
```

脚本会用本地 mock ParseFlow 服务完整走一遍：注册 → 登录 → token 校验 → 会话保存/列表/读取 → 进程重启后恢复 → 删除 → 401 → 设备授权 start/poll，全部通过即表示对接正常。

## 6. 安全要点

- `client_secret` 只存在于服务端 `.env`，`.gitignore` 已排除 `.env` 与 `server/data/`
- 所有 ParseFlow 响应以 HTTP 状态码判断成败，错误信息在 `message`
- Token 校验缓存 120 秒；`userId → token` 映射内存保存 20 小时，Token 过期返回 401 触发重登
