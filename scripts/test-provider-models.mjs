import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const UP_PORT = 3195
const APP_PORT = 3196
const seen = []
const up = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${UP_PORT}`)
  seen.push({ path: url.pathname + url.search, headers: req.headers })
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  if (url.pathname === '/v1/models') {
    if (url.search.includes('limit=')) {
      if (req.headers['x-api-key'] !== 'sk-anth-test' || req.headers['anthropic-version'] !== '2023-06-01') {
        return send(401, { error: { message: 'anthropic unauthorized' } })
      }
      return send(200, { data: [{ id: 'claude-x', display_name: 'Claude X' }, { id: 'claude-x' }, { id: 'claude-y' }] })
    }
    if (req.headers.authorization !== 'Bearer sk-openai-test') {
      return send(401, { error: { message: 'Incorrect API key provided' } })
    }
    return send(200, { data: [{ id: 'gpt-a' }, { id: 'gpt-b', name: 'GPT B' }, { id: 'gpt-a' }] })
  }
  if (url.pathname === '/deepseek/models') {
    if (req.headers.authorization !== 'Bearer sk-ds-test') {
      return send(401, { error: { message: 'bad deepseek key' } })
    }
    return send(200, { data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }] })
  }
  if (url.pathname === '/custom/models') return send(404, { error: { message: 'not here' } })
  if (url.pathname === '/custom/v1/models') {
    return send(200, { models: [{ id: 'fallback-model' }] })
  }
  if (url.pathname === '/badlist/models') {
    return send(200, { hello: 'world' })
  }
  if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      const body = JSON.parse(raw || '{}')
      seen.push({ chatModel: body.model, auth: req.headers.authorization })
      if (req.headers.authorization !== 'Bearer sk-openai-test') {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'unauthorized' } }))
        return
      }
      if (body.model !== 'glm-4.7') {
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: '模型不存在，请检查模型代码。' } }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
      res.write('data: {"model":"glm-4.7","choices":[{"index":0,"delta":{"role":"assistant","content":"ok"},"finish_reason":null}]}\n\n')
      res.write('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n')
      res.end('data: [DONE]\n\n')
    })
    return
  }
  send(404, { error: { message: 'mock not found' } })
})
await new Promise((r) => up.listen(UP_PORT, '127.0.0.1', r))

const app = spawn(process.execPath, ['server/index.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(APP_PORT), AUTH_MODE: 'local' },
  stdio: 'ignore',
})
const BASE = `http://127.0.0.1:${APP_PORT}`
const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}

try {
  await delay(900)
  const unauth = await call('/api/provider/models', { method: 'POST', body: { baseUrl: `http://127.0.0.1:${UP_PORT}/v1`, protocol: 'openai' } })
  assert.equal(unauth.status, 401, '未登录不能查询模型')

  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: { username: `models_${Date.now()}`, password: 'test123456' },
  })
  assert.equal(reg.status, 201)
  const token = reg.json.token

  const missing = await call('/api/provider/models', { method: 'POST', token, body: { protocol: 'openai' } })
  assert.equal(missing.status, 400, '缺少 API 地址返回 400')

  const badUrl = await call('/api/provider/models', { method: 'POST', token, body: { protocol: 'openai', baseUrl: 'ftp://example.com' } })
  assert.equal(badUrl.status, 400, '非 http(s) 地址被拒绝')

  // OpenAI 兼容：GET {base}/models + Bearer
  const openai = await call('/api/provider/models', {
    method: 'POST', token,
    body: { protocol: 'openai', baseUrl: `http://127.0.0.1:${UP_PORT}/v1`, apiKey: 'sk-openai-test' },
  })
  assert.equal(openai.status, 200)
  assert.deepEqual(openai.json.models.map((m) => m.id), ['gpt-a', 'gpt-b'])
  assert.ok(seen.some((s) => s.path === '/v1/models' && s.headers.authorization === 'Bearer sk-openai-test'))

  // Anthropic：GET {root}/v1/models?limit=1000 + x-api-key + anthropic-version
  const anth = await call('/api/provider/models', {
    method: 'POST', token,
    body: { protocol: 'anthropic', baseUrl: `http://127.0.0.1:${UP_PORT}`, apiKey: 'sk-anth-test' },
  })
  assert.equal(anth.status, 200)
  assert.deepEqual(anth.json.models.map((m) => m.id), ['claude-x', 'claude-y'])
  assert.equal(anth.json.models[0].name, 'Claude X')
  assert.ok(seen.some((s) => s.path === '/v1/models?limit=1000' && s.headers['x-api-key'] === 'sk-anth-test' && s.headers['anthropic-version'] === '2023-06-01'))

  // DeepSeek 模板走 /models
  const ds = await call('/api/provider/models', {
    method: 'POST', token,
    body: { template: 'deepseek', protocol: 'anthropic', baseUrl: `http://127.0.0.1:${UP_PORT}/deepseek`, apiKey: 'sk-ds-test' },
  })
  assert.equal(ds.status, 200)
  assert.deepEqual(ds.json.models.map((m) => m.id), ['deepseek-flash', 'deepseek-v4-pro'])

  // 已保存提供商的密钥兜底：草稿不填 Key 时使用云端保存的 Key
  await call('/api/cloud/config', {
    method: 'PUT', token,
    body: {
      apiKey: 'sk-openai-test',
      providers: [{ id: 'storedp', name: 'Stored', template: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${UP_PORT}/v1`, apiKey: 'sk-openai-test', models: ['gpt-a'] }],
      activeProviderId: 'storedp', activeModel: 'gpt-a',
    },
  })
  const fallbackKey = await call('/api/provider/models', {
    method: 'POST', token,
    body: { providerId: 'storedp', protocol: 'openai', baseUrl: `http://127.0.0.1:${UP_PORT}/v1` },
  })
  assert.equal(fallbackKey.status, 200)
  assert.deepEqual(fallbackKey.json.models.map((m) => m.id), ['gpt-a', 'gpt-b'])

  // 自愈回退：{base}/models 404 时尝试 {base}/v1/models，并支持 { models: [...] } 格式
  const fallback = await call('/api/provider/models', {
    method: 'POST', token,
    body: { protocol: 'openai', baseUrl: `http://127.0.0.1:${UP_PORT}/custom`, apiKey: 'sk-openai-test' },
  })
  assert.equal(fallback.status, 200)
  assert.deepEqual(fallback.json.models.map((m) => m.id), ['fallback-model'])

  // 上游 401/403 不能原样冒泡为 401（否则前端会误判登录失效），且提示检查 Key
  const wrongKey = await call('/api/provider/models', {
    method: 'POST', token,
    body: { protocol: 'openai', baseUrl: `http://127.0.0.1:${UP_PORT}/v1`, apiKey: 'sk-wrong' },
  })
  assert.notEqual(wrongKey.status, 401)
  assert.match(wrongKey.json.error?.message || '', /401.*API Key/)

  const badList = await call('/api/provider/models', {
    method: 'POST', token,
    body: { protocol: 'openai', baseUrl: `http://127.0.0.1:${UP_PORT}/badlist`, apiKey: 'sk-openai-test' },
  })
  assert.notEqual(badList.status, 200)
  assert.match(badList.json.error?.message || '', /模型列表/)

  // 保存自定义提供商后，用获取到的模型发消息：网关必须把 body.model 原样传给上游
  await call('/api/cloud/config', {
    method: 'PUT', token,
    body: {
      apiKey: 'sk-openai-test',
      providers: [
        { id: 'deepseek', name: 'DeepSeek API', template: 'deepseek', protocol: 'anthropic', baseUrl: 'https://api.deepseek.com', apiKey: '', models: ['deepseek-flash'], builtin: true },
        { id: 'zhipu', name: 'Zhipu', template: 'custom', protocol: 'openai', baseUrl: `http://127.0.0.1:${UP_PORT}/v1`, apiKey: 'sk-openai-test', models: ['glm-4.7'] },
      ],
      activeProviderId: 'zhipu', activeModel: 'glm-4.7',
    },
  })
  const chat = await fetch(`${BASE}/anthropic/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Provider-Id': 'zhipu',
    },
    body: JSON.stringify({
      model: 'glm-4.7',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
    }),
  })
  assert.equal(chat.status, 200)
  const chatText = await chat.text()
  assert.ok(chatText.includes('message_stop'))
  assert.ok(seen.some((s) => s.chatModel === 'glm-4.7' && s.auth === 'Bearer sk-openai-test'), '上游收到选中的自定义模型 ID')

  // 提供商未同步到云端时返回明确错误，不再静默落到 DeepSeek 导致「模型不存在」
  const unsynced = await fetch(`${BASE}/anthropic/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Provider-Id': 'not-saved-yet',
    },
    body: JSON.stringify({ model: 'glm-4.7', messages: [{ role: 'user', content: 'hi' }], stream: true }),
  })
  assert.equal(unsynced.status, 409)
  assert.equal((await unsynced.json()).error?.code, 'PROVIDER_NOT_SYNCED')

  console.log('提供商模型列表查询与自定义模型调用测试全部通过 ✅')
} finally {
  app.kill()
  up.close()
}
