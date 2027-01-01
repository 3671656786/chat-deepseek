import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DATA_DIR, DIST_DIR, saveJson } from './config.mjs'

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

/** 助手正文存于 blocks，规范化出 content 供只读分享页按 Markdown 渲染 */
const normalizeMessage = (m) => {
  const blocks = Array.isArray(m?.blocks) ? m.blocks : []
  const fromBlocks = blocks
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
  return {
    id: m?.id || '',
    role: m?.role === 'user' ? 'user' : 'assistant',
    content: typeof m?.content === 'string' && m.content ? m.content : fromBlocks,
    createdAt: m?.createdAt || 0,
    ...(blocks.length > 0 ? { blocks } : {}),
    ...(Array.isArray(m?.files) ? { files: m.files } : {}),
    ...(m?.usage ? { usage: m.usage } : {}),
  }
}

export const createShare = (userId, sessions, username = '') => {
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
    username: String(username || '').slice(0, 60),
    createdAt: now,
    expiresAt: now + TTL,
    sessions: sessions.map((s) => ({
      id: s.id,
      title: s.title || '新对话',
      createdAt: s.createdAt || now,
      updatedAt: s.updatedAt || now,
      messages: Array.isArray(s.messages) ? s.messages.map(normalizeMessage) : [],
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

/** 公开分享数据（不含 userId），供前端 /share/<id> 只读页渲染 */
export const getPublicShare = (id) => {
  const share = getShare(id)
  if (!share) return null
  return {
    id: share.id,
    username: share.username || '',
    createdAt: share.createdAt,
    expiresAt: share.expiresAt,
    sessions: share.sessions,
  }
}

/** 分享页交给前端 SPA 渲染，以复用官方 Markdown / 样式与多端适配 */
export const renderSharePage = () => {
  try {
    // index.html 使用相对路径引用 static/，在 /share/<id> 下需注入 base 避免解析为 /share/static/...
    return readFileSync(join(DIST_DIR, 'index.html'), 'utf8').replace(
      '<head>',
      '<head><base href="/">'
    )
  } catch {
    return '<!doctype html><meta charset="utf-8"><title>Chat-DeepSeek</title><body>请先在服务端运行 deploy 构建前端产物</body>'
  }
}
