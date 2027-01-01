import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const UP_PORT = 3192
const APP_PORT = 3193
const up = createServer((req, res) => {
  if (req.url === '/anthropic/v1/messages') {
    if (req.headers['anthropic-beta'] !== 'files-api-2025-04-14') {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Missing or invalid anthropic-beta header (request_id: mock)' } }))
      return
    }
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
try {
  await delay(900)
  const cfg = Buffer.from(JSON.stringify({
    template: 'deepseek', protocol: 'anthropic',
    baseUrl: `http://127.0.0.1:${UP_PORT}`, apiKey: 'test-key',
  })).toString('base64url')
  const base = `http://127.0.0.1:${APP_PORT}`
  const headers = { 'X-Provider-Config': cfg, 'Content-Type': 'application/json' }

  const msg = await fetch(`${base}/anthropic/v1/messages`, {
    method: 'POST',
    headers: { ...headers, 'anthropic-beta': 'files-api-2025-04-14' },
    body: JSON.stringify({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: [
        { type: 'document', source: { type: 'file', file_id: 'file_mock' } },
        { type: 'text', text: '总结这个文件' },
      ] }],
      stream: true,
    }),
  })
  assert.equal(msg.status, 200, '含附件的消息透传 anthropic-beta 并返回 200')
  assert.ok((await msg.text()).includes('message_stop'))

  const file = await fetch(`${base}/anthropic/v1/files`, {
    method: 'POST',
    headers: { ...headers, 'anthropic-beta': 'files-api-2025-04-14' },
    body: JSON.stringify({ filename: 'a.txt' }),
  })
  assert.equal(file.status, 200, 'Files API 透传 anthropic-beta 并返回 200')
  console.log('文件上传网关测试全部通过 ✅')
} finally {
  app.kill()
  up.close()
}
