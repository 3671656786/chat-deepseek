import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const PORT = '3194'
const BASE = `http://127.0.0.1:${PORT}`
const app = spawn(process.execPath, ['server/index.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT, AUTH_MODE: 'local' },
  stdio: 'ignore',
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
  const reg = await req('/api/auth/register', 'POST', { username: `shareimp_${Date.now()}`, password: 'test123456' })
  assert.equal(reg.status, 201)
  const published = await req('/api/shares', 'POST', {
    username: 'fengqinui',
    sessions: [{
      id: 'imp_s1', title: '可导入对话',
      messages: [
        { id: 'm1', role: 'user', content: '你好', files: [{ name: 'a.txt', size: 1024, isImage: false }], createdAt: 1 },
        { id: 'm2', role: 'assistant', blocks: [
          { type: 'thinking', thinking: '先想想', elapsedSeconds: 2 },
          { type: 'text', text: '# 标题\n\n**Markdown** 正文' },
        ], createdAt: 2 },
      ],
    }],
  }, reg.json.token)
  assert.equal(published.status, 201)
  const pub = await req(`/api/public/shares/${published.json.id}`)
  assert.equal(pub.status, 200)
  const s = pub.json.share.sessions[0]
  assert.equal(s.messages[0].files[0].name, 'a.txt', '附件信息保留')
  assert.equal(s.messages[1].content, '# 标题\n\n**Markdown** 正文', '助手正文规范化为 Markdown')
  assert.equal(s.messages[1].blocks[0].type, 'thinking', '思考块保留')
  assert.equal(s.messages[1].blocks[1].type, 'text', '文本块保留')
  const html = await (await fetch(`${BASE}/share/${published.json.id}`)).text()
  assert.ok(html.includes('<base href="/">'), '分享页注入 base 避免静态资源 404')
  console.log('分享导入数据源测试全部通过 ✅')
} finally {
  app.kill()
}
