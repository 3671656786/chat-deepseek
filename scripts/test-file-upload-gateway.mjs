import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const UP_PORT = 3192
const APP_PORT = 3193
let upstreamChecks = 0
const up = createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer test-key') {
    res.writeHead(401, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'invalid api key' } }))
    return
  }
  if (req.url === '/anthropic/v1/messages') {
    if (req.headers['anthropic-beta'] !== 'files-api-2025-04-14') {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Missing or invalid anthropic-beta header (request_id: mock)' } }))
      return
    }
    upstreamChecks += 1
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
    res.end('event: message_stop\ndata: {"type":"message_stop"}\n\n')
    return
  }
  if (req.url === '/anthropic/v1/files') {
    if (req.headers['anthropic-beta'] !== 'files-api-2025-04-14') {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Missing or invalid anthropic-beta header' } }))
      return
    }
    upstreamChecks += 1
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ id: 'file_mock' }))
    return
  }
  res.writeHead(404).end()
})
await new Promise((r) => up.listen(UP_PORT, '127.0.0.1', r))
const app = spawn(process.execPath, ['server/index.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(APP_PORT), AUTH_MODE: 'local' },
  stdio: 'ignore',
})
const base = `http://127.0.0.1:${APP_PORT}`
const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}
try {
  await delay(900)
  const headers = { 'Content-Type': 'application/json' }

  // 未登录禁止访问网关（不再支持本地自备 Key 模式）
  const unauth = await fetch(`${base}/anthropic/v1/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: 'deepseek-flash', messages: [] }),
  })
  assert.equal(unauth.status, 401, '未登录访问网关返回 401')

  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: { username: `gwtest_${Date.now()}`, password: 'test123456' },
  })
  assert.equal(reg.status, 201)
  const token = reg.json.token

  // 未配置 API Key 时明确提示
  const missing = await call('/anthropic/v1/messages', {
    method: 'POST',
    token,
    body: { model: 'deepseek-flash', messages: [] },
  })
  assert.equal(missing.status, 400)
  assert.equal(missing.json.error?.code, 'API_KEY_MISSING')

  // 密钥与上游地址只从服务端云端配置读取
  const saved = await call('/api/cloud/config', {
    method: 'PUT',
    token,
    body: {
      apiKey: 'test-key',
      providers: [{
        id: 'deepseek', name: 'DeepSeek API', template: 'deepseek', protocol: 'anthropic',
        baseUrl: `http://127.0.0.1:${UP_PORT}`, apiKey: 'test-key',
        models: ['deepseek-flash'], builtin: true,
      }],
      activeProviderId: 'deepseek',
      activeModel: 'deepseek-flash',
    },
  })
  assert.equal(saved.status, 200)

  const msg = await fetch(`${base}/anthropic/v1/messages`, {
    method: 'POST',
    headers: {
      ...headers,
      Authorization: `Bearer ${token}`,
      'X-Provider-Id': 'deepseek',
      'anthropic-beta': 'files-api-2025-04-14',
    },
    body: JSON.stringify({
      model: 'deepseek-flash',
      messages: [{
        role: 'user',
        content: [
          { type: 'document', source: { type: 'file', file_id: 'file_mock' } },
          { type: 'text', text: '总结这个文件' },
        ],
      }],
      stream: true,
    }),
  })
  assert.equal(msg.status, 200, '含附件的消息透传 anthropic-beta 并返回 200')
  assert.ok((await msg.text()).includes('message_stop'))

  const file = await fetch(`${base}/anthropic/v1/files`, {
    method: 'POST',
    headers: {
      ...headers,
      Authorization: `Bearer ${token}`,
      'X-Provider-Id': 'deepseek',
      'anthropic-beta': 'files-api-2025-04-14',
    },
    body: JSON.stringify({ filename: 'a.txt' }),
  })
  assert.equal(file.status, 200, 'Files API 透传 anthropic-beta 并返回 200')

  // 客户端无法通过旧请求头注入任意上游/密钥
  const forged = await fetch(`${base}/anthropic/v1/messages`, {
    method: 'POST',
    headers: {
      ...headers,
      Authorization: `Bearer ${token}`,
      'anthropic-beta': 'files-api-2025-04-14',
      'X-Provider-Config': Buffer.from(JSON.stringify({ baseUrl: 'http://127.0.0.1:1', apiKey: 'forged' })).toString('base64url'),
    },
    body: JSON.stringify({ model: 'deepseek-flash', messages: [], stream: true }),
  })
  assert.equal(forged.status, 200, '忽略客户端注入的 X-Provider-Config，仍使用服务端配置')
  assert.equal(upstreamChecks, 3)
  await call('/api/cloud/config', { method: 'DELETE', token })
  console.log('文件上传网关与强制登录测试全部通过 ✅')
} finally {
  app.kill()
  up.close()
}
