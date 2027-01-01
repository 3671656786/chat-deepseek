import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PF_PORT = 19999
const APP_PORT = 19998
const PF_BASE = `http://127.0.0.1:${PF_PORT}`
const APP_BASE = `http://127.0.0.1:${APP_PORT}`

const cloud = new Map()
let pollCount = 0

const send = (res, status, data) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}
const readJson = async (req) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

const pf = createServer(async (req, res) => {
  const url = new URL(req.url, PF_BASE)
  const p = url.pathname
  const body = req.method === 'POST' || req.method === 'PUT' ? await readJson(req) : {}

  if (p === '/api/auth/login' || p === '/api/auth/register') {
    if (body.password === 'wrong-password') {
      return send(res, 401, { code: 40101, message: 'ParseFlow 用户名或密码错误（mock）' })
    }
    return send(res, 200, {
      code: 0, message: 'ok',
      data: { token: 'pf-token-valid', user: { id: 'u1', uid: '12345678', username: body.username || 'tester' } },
    })
  }
  if (p === '/api/external-auth/token/verify') {
    if (body.clientId !== 'cli_test' || body.clientSecret !== 'eas_secret_test') {
      return send(res, 401, { code: 40110, message: '客户端凭据无效' })
    }
    if (body.token !== 'pf-token-valid') {
      return send(res, 401, { code: 40110, message: 'token 无效' })
    }
    return send(res, 200, { code: 0, data: { ok: true, valid: true, userId: 'u1', uid: '12345678', username: 'tester' } })
  }
  if (p === '/api/external-auth/start') {
    return send(res, 200, {
      code: 0, data: {
        device_code: 'dev-123', user_code: 'AB2C-9XYK', expires_in: 300, interval: 1,
        verification_path: '/user?tab=extauth', auth_cost: 100, first_free: true, free_per_day: 1,
      },
    })
  }
  if (p === '/api/external-auth/poll') {
    pollCount += 1
    if (pollCount === 1) return send(res, 200, { code: 0, data: { status: 'pending' } })
    return send(res, 200, {
      code: 0, data: {
        status: 'authorized',
        apiKey: { id: 'k1', name: '外部应用:chat-deepseek', secret: 'apk_test_secret' },
        sessionToken: 'pf-token-valid',
        tokenType: 'Bearer',
        expiresIn: 86400,
        user: { id: 'u1', uid: '12345678', username: 'tester' },
      },
    })
  }
  if (p.startsWith('/api/external-auth/cloud/')) {
    if (req.headers['x-client-id'] !== 'cli_test' || req.headers['x-client-secret'] !== 'eas_secret_test') {
      return send(res, 401, { message: '客户端凭据无效' })
    }
    if (req.headers.authorization !== 'Bearer pf-token-valid') {
      return send(res, 401, { message: '登录已失效' })
    }
    const rest = p.slice('/api/external-auth/cloud/'.length)
    const [ns, ...keyParts] = rest.split('/')
    const key = keyParts.join('/')
    if (ns !== 'sessions') return send(res, 404, { message: '命名空间不存在' })
    if (!key && req.method === 'GET') {
      return send(res, 200, {
        code: 0, data: { ns, count: cloud.size, keys: [...cloud.keys()].map((k) => ({
          key: k, size: Buffer.byteLength(JSON.stringify(cloud.get(k) || {})), updatedAt: Date.now(),
        })) },
      })
    }
    if (!key && req.method === 'DELETE') { cloud.clear(); return send(res, 200, { code: 0 }) }
    if (req.method === 'PUT') { cloud.set(key, body.value); return send(res, 200, { code: 0 }) }
    if (req.method === 'GET') return send(res, 200, { code: 0, data: { ok: true, key, value: cloud.get(key) ?? null } })
    if (req.method === 'DELETE') { cloud.delete(key); return send(res, 200, { code: 0 }) }
  }
  send(res, 404, { message: 'mock not found' })
})

const call = async (path, { method = 'GET', body, token } = {}) => {
  const res = await fetch(APP_BASE + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

let last = null
const assert = (cond, label) => {
  if (!cond) throw new Error(`FAIL: ${label} | last=${JSON.stringify(last)}`)
  console.log(`  [PASS] ${label}`)
}
// 清理本测试用户 u1 的历史残留，不影响真实用户数据
const TEST_DIR = join(ROOT, 'server', 'data')
fs.rmSync(join(TEST_DIR, 'users', 'homes', 'u1'), { recursive: true, force: true })
try {
  const sharesFile = join(TEST_DIR, 'shares.json')
  if (fs.existsSync(sharesFile)) {
    const items = JSON.parse(fs.readFileSync(sharesFile, 'utf8'))
    fs.writeFileSync(sharesFile, JSON.stringify(items.filter((s) => s.userId !== 'u1'), null, 2))
  }
} catch {}

const check = async (path, opts) => {
  last = await call(path, opts)
  return last
}

const startApp = () => new Promise((resolve) => {
  const child = spawn(process.execPath, [join(ROOT, 'server', 'index.mjs')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(APP_PORT),
      AUTH_MODE: 'parseflow',
      PARSEFLOW_API_BASE: PF_BASE,
      PARSEFLOW_CLIENT_ID: 'cli_test',
      PARSEFLOW_CLIENT_SECRET: 'eas_secret_test',
    },
    stdio: 'ignore',
  })
  setTimeout(() => resolve(child), 700)
})

const stopApp = async (child) => {
  if (!child || child.killed) return
  try { process.kill(child.pid) } catch {}
}

await new Promise((r) => pf.listen(PF_PORT, '127.0.0.1', r))
let app
try {
  console.log('\n=== ParseFlow 外置登录 + 云端保存 验收 ===')
  app = await startApp()

  const cfg = await check('/api/auth/config')
  assert(cfg.status === 200 && cfg.json.parseflowEnabled === true, 'auth/config 返回 parseflow 模式与注册引导地址')

  const usersPath = join(ROOT, 'server', 'data', 'users.json')
  const beforeUsers = fs.existsSync(usersPath) ? fs.readFileSync(usersPath, 'utf8') : null
  const reg = await check('/api/auth/register', { method: 'POST', body: { username: 'tester', password: '123456' } })
  assert(reg.status === 403 && /ParseFlow/.test(reg.json.error?.message || ''), 'PF 模式拒绝本站注册（返回 403 引导至 ParseFlow）')

  const afterUsers = fs.existsSync(usersPath) ? fs.readFileSync(usersPath, 'utf8') : null
  assert(beforeUsers === afterUsers, 'PF 模式未写入本地 users.json')

  const badLogin = await check('/api/auth/login', { method: 'POST', body: { username: 'tester', password: 'wrong-password' } })
  assert(badLogin.status === 401 && badLogin.json.error?.message === 'ParseFlow 用户名或密码错误（mock）', 'PF 账号密码登录失败时透传 PF message')

  const login = await check('/api/auth/login', { method: 'POST', body: { username: 'tester', password: '123456' } })
  assert(login.status === 200 && login.json.user?.username === 'tester', '使用 ParseFlow 账号密码直接登录成功')

  const me = await check('/api/auth/me', { token: login.json.token })
  assert(me.status === 200 && me.json.user?.id === 'u1', 'token/verify 校验通过并缓存')

  const session = { schemaVersion: 1, id: 'sess_1', title: '测试会话', messages: [{ id: 'm1', role: 'user', content: '你好' }] }
  const put = await check('/api/cloud/sessions/sess_1', { method: 'PUT', body: session, token: login.json.token })
  assert(put.status === 200 && put.json.ok === true, 'PUT 会话写入本机 server/data/cloud/')
  const now = new Date()
  const monthDir = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const cloudFile = join(ROOT, 'server', 'data', 'users', 'homes', 'u1', 'cloud', 'chat-deepseek', monthDir, 'sess_1.json')
  assert(cloud.size === 0 && fs.existsSync(cloudFile),
    '会话按 users/homes/<userId>/cloud/<ns>/<月份>/ 隔离存储，未写入 PF 云端 KV')

  const list = await check('/api/cloud/sessions', { token: login.json.token })
  assert(list.status === 200 && list.json.sessions?.some((s) => s.id === 'sess_1'), 'GET 列表组装统一会话数组')

  const one = await check('/api/cloud/sessions/sess_1', { token: login.json.token })
  assert(one.json.session?.title === '测试会话', 'GET 单条读取会话')

  const usage = await check('/api/cloud/usage', { token: login.json.token })
  assert(
    usage.status === 200 && usage.json.limitMB === 50 && usage.json.usedBytes > 0 && usage.json.count === 1,
    'GET /api/cloud/usage 返回已用容量(MB)与 50MB 上限'
  )

  // 模拟进程重启 / 换浏览器：内存 userId→token 映射丢失，仅靠 verifyToken 重建
  await stopApp(app)
  app = await startApp()
  const restored = await check('/api/cloud/sessions/sess_1', { token: 'pf-token-valid' })
  assert(restored.status === 200 && restored.json.session?.id === 'sess_1', '重启后凭 PF token 自动重建映射并读取云端会话')

  const del = await check('/api/cloud/sessions/sess_1', { method: 'DELETE', token: 'pf-token-valid' })
  assert(del.status === 200, 'DELETE 删除云端会话')

  const gone = await check('/api/cloud/sessions/sess_1', { token: 'pf-token-valid' })
  assert(gone.json.session === null, '删除后读取为空')

  const bad = await check('/api/cloud/sessions', { token: 'invalid-token' })
  assert(bad.status === 401, '无效 token 返回 401')

  const devStart = await check('/api/pf-auth/start', { method: 'POST', body: { deviceName: 'test' } })
  assert(devStart.status === 200 && devStart.json.userCode === 'AB2C-9XYK', '设备授权 start 返回 user_code 与验证链接')

  const poll1 = await check(`/api/pf-auth/wait?device=${devStart.json.deviceCode}`, { method: 'POST' })
  assert(poll1.json.status === 'pending', '设备授权首次轮询 pending')
  const poll2 = await check(`/api/pf-auth/wait?device=${devStart.json.deviceCode}`, { method: 'POST' })
  assert(poll2.json.status === 'authorized' && poll2.json.token === 'pf-token-valid', '设备授权换取 sessionToken')

  const devMe = await check('/api/auth/me', { token: poll2.json.token })
  assert(devMe.status === 200, '设备授权凭据可用于后续鉴权')

  // 分享链接：接口存储到 server/data/shares.json，每用户最多 10 个
  const sample = [{ id: 'sess_share', title: '分享测试', messages: [{ id: 'm1', role: 'user', content: '<script>安全</script>' }, { id: 'm2', role: 'assistant', blocks: [{ type: 'text', text: '**Markdown 正文**' }] }] }]
  const shareIds = []
  for (let i = 0; i < 10; i += 1) {
    const created = await check('/api/shares', { method: 'POST', body: { sessions: sample }, token: 'pf-token-valid' })
    assert(created.status === 201 && created.json.id, `创建第 ${i + 1} 个分享链接`)
    shareIds.push(created.json.id)
  }
  const overflow = await check('/api/shares', { method: 'POST', body: { sessions: sample }, token: 'pf-token-valid' })
  assert(overflow.status === 400 && /10/.test(overflow.json.error?.message || ''), '超过 10 个活跃分享时拒绝创建')

  const sharesFile = join(ROOT, 'server', 'data', 'shares.json')
  const stored = JSON.parse(fs.readFileSync(sharesFile, 'utf8'))
  const mine = stored.filter((s) => s.userId === 'u1')
  assert(mine.length === 10 && mine.every((s) => s.userId === 'u1'), '分享链接已持久化到 shares.json 并按用户隔离')

  const page = await fetch(`${APP_BASE}/share/${shareIds[0]}`)
  const html = await page.text()
  assert(page.status === 200 && html.includes('id="root"'), '/share/<id> 返回官方风格只读分享页 SPA')

  const pub = await fetch(`${APP_BASE}/api/public/shares/${shareIds[0]}`)
  const pubJson = await pub.json()
  assert(pub.status === 200 && pubJson.share?.sessions?.[0]?.messages?.[0]?.content === '<script>安全</script>',
    '公开分享接口返回原始会话数据，由前端安全渲染（不拼 HTML）')
  assert(pubJson.share?.sessions?.[0]?.messages?.[1]?.content === '**Markdown 正文**',
    '助手 blocks 正文规范化为 content，分享页可按 Markdown 渲染')

  const delShare = await check(`/api/shares/${shareIds[0]}`, { method: 'DELETE', token: 'pf-token-valid' })
  assert(delShare.status === 200, '取消分享链接')
  const afterDel = await check('/api/shares', { token: 'pf-token-valid' })
  assert(afterDel.json.shares.length === 9, '取消后剩余 9 个分享')
  const pubGone = await fetch(`${APP_BASE}/api/public/shares/${shareIds[0]}`)
  assert(pubGone.status === 404, '取消后公开分享链接立即失效')

  const shareNoAuth = await check('/api/shares', { method: 'GET' })
  assert(shareNoAuth.status === 401, '未登录访问分享接口返回 401')

  console.log('\n全部验收通过 ✅\n')
} finally {
  await stopApp(app)
  pf.close()
}
