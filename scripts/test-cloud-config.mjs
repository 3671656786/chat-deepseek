import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const ROOT = process.cwd()
const FILE = join(ROOT, 'server', 'data', 'cloud-configs.json')
const PORT = '3191'
const BASE = `http://127.0.0.1:${PORT}`
const app = spawn(process.execPath, ['server/index.mjs'], {
  cwd: ROOT, env: { ...process.env, PORT, AUTH_MODE: 'local' }, stdio: 'ignore',
})
const req = async (path, method = 'GET', body = null, token = '') => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}
try {
  await delay(900)
  assert.equal((await req('/api/cloud/config')).status, 401, '未登录禁止访问云端配置')
  const reg = await req('/api/auth/register', 'POST', { username: `cfgtest_${Date.now()}`, password: 'test123456' })
  assert.equal(reg.status, 201)
  const token = reg.json.token
  const payload = {
    apiKey: 'sk-SECRET-TEST-KEY-123456',
    providers: [{ id: 'custom', name: 'My GW', template: 'custom', protocol: 'openai', baseUrl: 'https://gw.example/v1', apiKey: 'sk-PROVIDER-SECRET', models: ['m1'], builtin: false }],
    activeProviderId: 'custom', activeModel: 'm1', reasoningEffort: 'max', thinking: true, search: false, safetyCheck: true,
  }
  assert.equal((await req('/api/cloud/config', 'PUT', payload, token)).status, 200)
  const got = await req('/api/cloud/config', 'GET', null, token)
  assert.deepEqual(got.json.config, payload, '云端配置完整存取（含 API Key 与自定义模型）')
  const raw = readFileSync(FILE, 'utf8')
  assert.ok(!raw.includes('sk-SECRET-TEST-KEY') && !raw.includes('sk-PROVIDER-SECRET'), '磁盘文件不含明文密钥')
  const usage = await req('/api/cloud/usage', 'GET', null, token)
  assert.ok(usage.json.dataBytes > 0 && usage.json.usedBytes >= usage.json.dataBytes,
    '云端配置计入总容量并单独返回 dataBytes')
  assert.ok(usage.json.limitMB === 50, '总容量上限仍为 50MB')
  assert.equal((await req('/api/cloud/config', 'DELETE', null, token)).status, 200)
  assert.equal((await req('/api/cloud/config', 'GET', null, token)).json.config, null, '删除后配置清空')
  assert.equal((await req('/api/cloud/usage', 'GET', null, token)).json.dataBytes, 0, '删除后数据占用归零')
  console.log('云端配置加密存取测试全部通过 ✅')
} finally {
  app.kill()
}
