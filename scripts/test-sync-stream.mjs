import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rmSync, mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = join(ROOT, 'server', 'data', 'sync-stream-test-tmp')
const PORT = 3194
const BASE = `http://127.0.0.1:${PORT}`
rmSync(DATA_DIR, { recursive: true, force: true })
mkdirSync(DATA_DIR, { recursive: true })

const app = spawn(process.execPath, ['server/index.mjs'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), AUTH_MODE: 'local', DATA_DIR },
  stdio: 'ignore',
})

const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (path.includes('?stream=1')) {
    const text = await res.text()
    return { status: res.status, text, contentType: res.headers.get('content-type') || '' }
  }
  return { status: res.status, json: await res.json().catch(() => ({})) }
}

const parseSse = (text) => {
  const events = []
  for (const block of text.split(/\n\n/)) {
    if (!block.trim()) continue
    let event = 'message'
    const data = []
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trim())
    }
    if (data.length) events.push({ event, data: JSON.parse(data.join('\n')) })
  }
  return events
}

const waitReady = async () => {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`)
      if (res.ok) return
    } catch {}
    await delay(100)
  }
  throw new Error('server did not start')
}

try {
  await waitReady()
  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: { username: `stream_${Date.now()}`, password: 'test123456' },
  })
  assert.equal(reg.status, 201)
  const token = reg.json.token

  const other = await call('/api/auth/register', {
    method: 'POST',
    body: { username: `stream_b_${Date.now()}`, password: 'test123456' },
  })
  assert.equal(other.status, 201)
  const otherToken = other.json.token

  const sessions = [
    { schemaVersion: 1, id: 'sess_a', title: 'A', createdAt: 1000, updatedAt: 1000, messages: [] },
    { schemaVersion: 1, id: 'sess_b', title: 'B', createdAt: 2000, updatedAt: 2000, messages: [{ id: 'm1', role: 'user', content: '你好' }] },
    { schemaVersion: 1, id: 'sess_c', title: 'C', createdAt: 3000, updatedAt: 3000, messages: [] },
  ]
  for (const session of sessions) {
    const res = await call(`/api/cloud/sessions/${session.id}`, { method: 'PUT', body: session, token })
    assert.equal(res.status, 200)
  }

  // 清单接口：只返回元数据，且按账号隔离
  const manifest = await call('/api/cloud/sessions/manifest', { token })
  assert.equal(manifest.status, 200)
  assert.equal(manifest.json.sessions.length, 3)
  assert.deepEqual(
    manifest.json.sessions.map((s) => s.id).sort(),
    ['sess_a', 'sess_b', 'sess_c']
  )
  assert.ok(manifest.json.sessions.every((s) => typeof s.updatedAt === 'number' && s.size > 0))
  assert.ok(!('messages' in manifest.json.sessions[0]), '清单不包含会话正文')

  const otherManifest = await call('/api/cloud/sessions/manifest', { token: otherToken })
  assert.equal(otherManifest.json.sessions.length, 0, '另一账号看不到当前账号会话')

  // 流式下载 SSE：start -> session x3 -> done
  const stream = await call('/api/cloud/sessions?stream=1', { token })
  assert.equal(stream.status, 200)
  assert.ok(stream.contentType.includes('text/event-stream'))
  const events = parseSse(stream.text)
  assert.equal(events[0].event, 'start')
  assert.equal(events[0].data.total, 3)
  assert.ok(events[0].data.totalBytes > 0)
  const sessionEvents = events.filter((e) => e.event === 'session')
  assert.equal(sessionEvents.length, 3)
  assert.deepEqual(
    sessionEvents.map((e) => e.data.index).sort((a, b) => a - b),
    [1, 2, 3]
  )
  assert.deepEqual(
    sessionEvents.map((e) => e.data.session.id).sort(),
    ['sess_a', 'sess_b', 'sess_c']
  )
  assert.equal(events.at(-1).event, 'done')

  // 未登录访问流式接口 / 清单接口返回 401
  assert.equal((await call('/api/cloud/sessions?stream=1')).status, 401)
  assert.equal((await call('/api/cloud/sessions/manifest')).status, 401)

  console.log('云端会话流式下载与清单接口测试全部通过 ✅')
} finally {
  app.kill()
  await delay(120)
  rmSync(DATA_DIR, { recursive: true, force: true })
}
