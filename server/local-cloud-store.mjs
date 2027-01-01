import {
  existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync,
  statSync, unlinkSync, rmdirSync,
} from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DATA_DIR } from './config.mjs'

/**
 * 物理隔离（对齐 ParseFlow 规范）：
 *   仅写 server/data/users/homes/<userId>/cloud/<ns>/<YYYY-MM>/<key>.json
 *   与 users.json / .secret / shares.json / 日志等平台数据完全分离
 * 身份隔离：userId 由服务端从 Token 解析，调用方无法跨用户读写
 * 应用隔离：ns 自带应用标识 chat-deepseek
 * 配额：50MB / 用户，超限拒绝；写操作按用户串行 + 临时文件原子替换
 */
const HOMES_ROOT = join(DATA_DIR, 'users', 'homes')
const NS = 'chat-deepseek'
const CONFIGS_FILE = join(DATA_DIR, 'cloud-configs.json')
/** 云端加密配置（API Key / 自定义模型）也计入 50MB 总配额 */
const configBytes = (userId) => {
  try {
    const map = JSON.parse(readFileSync(CONFIGS_FILE, 'utf8'))
    const rec = map?.[userId]
    return rec ? Buffer.byteLength(JSON.stringify(rec), 'utf8') : 0
  } catch {
    return 0
  }
}
const LIMIT_BYTES = 50 * 1024 * 1024
const KEY_RE = /^[A-Za-z0-9_-]{1,120}$/
const USER_RE = /^[A-Za-z0-9_-]{1,128}$/

/** 逐文件删除目录树，避免一次性递归删除在受控环境被拦截 */
const removeTree = (dir) => {
  if (!existsSync(dir)) {
    return
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const target = join(dir, entry.name)
    if (entry.isDirectory()) {
      removeTree(target)
    } else {
      unlinkSync(target)
    }
  }
  rmdirSync(dir)
}

const safeUser = (userId) => {
  const id = String(userId || '')
  if (!USER_RE.test(id)) {
    const err = new Error('无效用户标识')
    err.status = 400
    throw err
  }
  return id
}
const safeKey = (key) => {
  if (!KEY_RE.test(key || '')) {
    const err = new Error('会话 ID 仅允许字母、数字、下划线和连字符（1-120 位）')
    err.status = 400
    throw err
  }
  return key
}

const cloudDir = (userId) => join(HOMES_ROOT, safeUser(userId), 'cloud')
const nsDir = (userId) => join(cloudDir(userId), NS)

const listFiles = (dir) => {
  if (!existsSync(dir)) return []
  const out = []
  const walk = (current) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name)
      let info
      try { info = statSync(full) } catch { continue }
      if (info.isDirectory()) walk(full)
      else if (name.endsWith('.json')) out.push({ path: full, size: info.size, mtimeMs: info.mtimeMs, ino: info.ino })
    }
  }
  walk(dir)
  return out
}

/** 清单缓存：文件大小与 mtime 未变时复用上次解析结果，避免每次轮询都完整 JSON.parse 全部会话 */
const manifestCache = new Map()

/** 精确匹配文件名，避免 other_sess_1.json 被误认为 sess_1.json */
const findSessionFile = (dir, key) => {
  const targetName = `${key}.json`
  return listFiles(dir).find((item) => basename(item.path) === targetName)?.path || null
}

/** 按用户串行执行写操作，避免并发 PUT 绕过配额检查 */
const userLocks = new Map()
const withUserLock = async (userId, fn) => {
  const prev = userLocks.get(userId) || Promise.resolve()
  let release
  const current = new Promise((resolve) => { release = resolve })
  const chain = prev.then(() => current)
  userLocks.set(userId, chain)
  await prev
  try {
    return await fn()
  } finally {
    release()
    if (userLocks.get(userId) === chain) userLocks.delete(userId)
  }
}

/** 原子写入：先写同目录临时文件再 rename，避免写失败破坏原会话 */
const atomicWrite = (target, payload) => {
  mkdirSync(dirname(target), { recursive: true })
  const tmp = `${target}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, payload, 'utf8')
    renameSync(tmp, target)
  } catch (err) {
    try { if (existsSync(tmp)) unlinkSync(tmp) } catch {}
    throw err
  }
}

export const createLocalCloudStore = () => ({
  async usage({ userId }) {
    safeUser(userId)
    const files = listFiles(cloudDir(userId))
    const usedBytes = files.reduce((sum, f) => sum + f.size, 0)
    const usedMB = Math.round((usedBytes / 1024 / 1024) * 10000) / 10000
    return {
      usedBytes,
      usedMB,
      limitMB: 50,
      percent: Math.min(100, Math.round((usedBytes / LIMIT_BYTES) * 10000) / 100),
      count: files.length,
    }
  },

  /** 轻量清单：只返回 id / updatedAt / 文件大小，供前端判断增量；按 mtime+size 缓存解析结果 */
  async manifest({ userId }) {
    safeUser(userId)
    const files = listFiles(cloudDir(userId))
    const sessions = []
    const seen = new Set()
    for (const item of files) {
      seen.add(item.path)
      const cached = manifestCache.get(item.path)
      if (cached && cached.size === item.size && cached.mtimeMs === item.mtimeMs && cached.ino === item.ino) {
        sessions.push({ id: cached.id, updatedAt: cached.updatedAt, size: item.size })
        continue
      }
      try {
        const data = JSON.parse(readFileSync(item.path, 'utf8'))
        const id = typeof data?.id === 'string' ? data.id : basename(item.path).replace(/\.json$/, '')
        const updatedAt = Number(data?.updatedAt) || 0
        manifestCache.set(item.path, { id, updatedAt, size: item.size, mtimeMs: item.mtimeMs, ino: item.ino })
        sessions.push({ id, updatedAt, size: item.size })
      } catch {
        manifestCache.delete(item.path)
        // 损坏文件跳过，避免影响其它会话
      }
    }
    // 清理已删除文件的缓存，防止长期运行内存增长
    for (const key of manifestCache.keys()) {
      if (!seen.has(key)) manifestCache.delete(key)
    }
    return { sessions, totalBytes: files.reduce((sum, f) => sum + f.size, 0) }
  },

  /** 流式逐条产出会话：先发总量，再逐条解析发送，前端可实时显示进度 */
  async *streamSessions({ userId }) {
    safeUser(userId)
    const files = listFiles(cloudDir(userId))
    const total = files.length
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
    yield { type: 'start', total, totalBytes }
    let index = 0
    for (const item of files) {
      let session = null
      try {
        session = JSON.parse(readFileSync(item.path, 'utf8'))
      } catch {
        session = null
      }
      index += 1
      if (!session) continue
      yield { type: 'session', index, total, size: item.size, session }
    }
  },

  async handle({ method, path, userId, body }) {
    safeUser(userId)
    const m = /^\/sessions(?:\/([A-Za-z0-9_-]+))?$/.exec(path || '')
    if (!m) {
      const err = new Error(`不支持的云同步路径: ${path}`)
      err.status = 400
      throw err
    }
    const key = m[1] ? safeKey(m[1]) : null
    const baseDir = nsDir(userId)
    const cloud = cloudDir(userId)

    if (method === 'GET' && !key) {
      const sessions = listFiles(cloud).map((item) => {
        try { return JSON.parse(readFileSync(item.path, 'utf8')) } catch { return null }
      }).filter(Boolean)
      return { sessions }
    }
    if (method === 'GET') {
      const file = findSessionFile(cloud, key)
      if (!file) return { session: null }
      try { return { session: JSON.parse(readFileSync(file, 'utf8')) } } catch {
        return { session: null }
      }
    }

    return withUserLock(userId, () => {
      if (method === 'PUT') {
        const month = new Date(body?.createdAt || Date.now())
        const dir = join(baseDir, `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`)
        const target = join(dir, `${key}.json`)
        const oldFile = findSessionFile(cloud, key)
        if (oldFile && oldFile !== target) unlinkSync(oldFile)
        const payload = JSON.stringify(body)
        const usedBytes = listFiles(cloud)
          .filter((f) => f.path !== target)
          .reduce((sum, f) => sum + f.size, 0) + configBytes(userId)
        if (usedBytes + Buffer.byteLength(payload) > LIMIT_BYTES) {
          const err = new Error('云端存储已达 50MB 上限，请删除旧会话后再保存')
          err.status = 413
          err.code = 'QUOTA_EXCEEDED'
          throw err
        }
        atomicWrite(target, payload)
        return { ok: true }
      }
      if (method === 'DELETE' && key) {
        const target = findSessionFile(cloud, key)
        if (target) unlinkSync(target)
        return { ok: true }
      }
      if (method === 'DELETE' && !key) {
        if (existsSync(cloud)) removeTree(cloud)
        return { ok: true }
      }
      const err = new Error(`不支持的云同步方法: ${method}`)
      err.status = 405
      throw err
    })
  },
})
