import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DATA_DIR, saveJson } from './config.mjs'

const SHARES_FILE = join(DATA_DIR, 'shares.json')
export const MAX_ACTIVE_SHARES = 10
const TTL = 7 * 24 * 60 * 60 * 1000

const load = () => {
  try {
    const data = JSON.parse(readFileSync(SHARES_FILE, 'utf8'))
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

const prune = (items) => {
  const now = Date.now()
  const active = items.filter((s) => s.expiresAt > now)
  if (active.length !== items.length) saveJson(SHARES_FILE, active)
  return active
}

export const listShares = (userId) => prune(load()).filter((s) => s.userId === userId)

export const createShare = (userId, sessions) => {
  const current = prune(load())
  const mine = current.filter((s) => s.userId === userId)
  if (mine.length >= MAX_ACTIVE_SHARES) {
    const err = new Error(`最多同时保留 ${MAX_ACTIVE_SHARES} 个分享中对话，请先删除旧分享`)
    err.status = 400
    throw err
  }
  if (!Array.isArray(sessions) || sessions.length === 0 || sessions.length > 20) {
    const err = new Error('请选择 1-20 组对话进行分享')
    err.status = 400
    throw err
  }
  const now = Date.now()
  const share = {
    id: randomBytes(12).toString('base64url'),
    userId,
    createdAt: now,
    expiresAt: now + TTL,
    sessions: sessions.map((s) => ({
      id: s.id,
      title: s.title || '新对话',
      createdAt: s.createdAt || now,
      updatedAt: s.updatedAt || now,
      messages: Array.isArray(s.messages) ? s.messages : [],
    })),
  }
  current.push(share)
  saveJson(SHARES_FILE, current)
  return { id: share.id, createdAt: share.createdAt, expiresAt: share.expiresAt, count: share.sessions.length }
}

export const deleteShare = (userId, id) => {
  const current = prune(load())
  const next = current.filter((s) => !(s.id === id && s.userId === userId))
  if (next.length === current.length) {
    const err = new Error('分享不存在或无权删除')
    err.status = 404
    throw err
  }
  saveJson(SHARES_FILE, next)
}

export const getShare = (id) => prune(load()).find((s) => s.id === id) || null

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** 只读分享页：服务端输出 HTML，数据与文案均做转义防 XSS */
export const renderSharePage = (share) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>分享对话 · Chat-DeepSeek</title>
<style>
body{margin:0;background:#f7f8fa;color:#1f2329;font:14px/1.6 system-ui,-apple-system,sans-serif}
main{max-width:760px;margin:24px auto;padding:0 16px}
h1{font-size:18px;margin:0 0 4px}.meta{color:#8a919f;font-size:12px;margin-bottom:20px}
section{background:#fff;border-radius:12px;padding:16px 20px;margin-bottom:16px;box-shadow:0 1px 4px rgba(0,0,0,.04)}
h2{font-size:15px;margin:0 0 12px;border-bottom:1px solid #eceef2;padding-bottom:8px}
.msg{margin:12px 0}.who{font-size:12px;color:#8a919f;margin-bottom:4px}.body{white-space:pre-wrap;word-break:break-word}
.user .body{background:#eef3ff;border-radius:10px;padding:8px 12px;display:inline-block}
.foot{text-align:center;color:#8a919f;font-size:12px;margin:24px 0}
</style></head><body><main>
<h1>分享对话</h1>
<div class="meta">共 ${share.sessions.length} 组对话 · 有效期至 ${new Date(share.expiresAt).toLocaleDateString('zh-CN')}</div>
${share.sessions.map((s) => `<section>
<h2>${esc(s.title)}</h2>
${s.messages.map((m) => `<div class="msg ${m.role === 'user' ? 'user' : 'assistant'}">
<div class="who">${m.role === 'user' ? '用户' : '助手'}</div>
<div class="body">${esc(Array.isArray(m.blocks)
    ? m.blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
    : m.content || '')}</div>
</div>`).join('')}
</section>`).join('')}
<div class="foot">由 Chat-DeepSeek 生成 · 内容由 AI 生成，请仔细甄别</div>
</main></body></html>`
