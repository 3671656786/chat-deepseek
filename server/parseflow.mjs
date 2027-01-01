import { config } from './config.mjs'

const PF = config.parseflow
const TOKEN_TTL = 20 * 60 * 60 * 1000   // PF sessionToken 24h，本地映射 20h 过期
const VERIFY_TTL = 60 * 1000            // token/verify 缓存 60 秒

const tokenByUser = new Map()           // userId -> { token, expireAt }
const verifyCache = new Map()           // token -> { userId, expireAt }
const userInfoByUser = new Map()        // userId -> { id, username }
const deviceCodes = new Map()           // deviceCode -> { expiresAt, interval }

const clientBody = (extra = {}) => ({
  clientId: PF.clientId,
  ...(PF.clientSecret ? { clientSecret: PF.clientSecret } : {}),
  ...extra,
})

const pfFetch = async (path, { method = 'POST', body, headers = {} } = {}) => {
  const res = await fetch(`${PF.base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const json = await res.json().catch(() => ({}))
  return { res, json }
}

export const isParseFlowMode = () =>
  config.authMode === 'parseflow' && Boolean(PF.clientId)

export const saveUserToken = (userId, token, username) => {
  if (userId && token) {
    tokenByUser.set(String(userId), { token, expireAt: Date.now() + TOKEN_TTL })
  }
  if (userId && username) userInfoByUser.set(String(userId), { id: String(userId), username })
}

export const getExternalUser = (userId) => userInfoByUser.get(String(userId)) || null

export const getTokenByUser = (userId) => {
  const hit = tokenByUser.get(String(userId))
  if (!hit) return null
  if (hit.expireAt <= Date.now()) {
    tokenByUser.delete(String(userId))
    return null
  }
  return hit.token
}

export const clearUserToken = (userId) => tokenByUser.delete(String(userId))

/** 转发 PF 注册/登录；返回与本地 auth.mjs 一致的 { user, token } 或 { error } */
export const externalAuth = async (action, username, password) => {
  if (!isParseFlowMode()) return { error: 'ParseFlow 账号模式未配置' }
  try {
    const { res, json } = await pfFetch(`/api/auth/${action}`, {
      body: { username, password },
    })
    if (!res.ok || !json.data?.token) {
      return { error: json.message || (action === 'login' ? '用户名或密码错误' : '注册失败') }
    }
    const { id, uid, username: name } = json.data.user || {}
    const userId = String(id || uid || '')
    saveUserToken(userId, json.data.token, name)
    return {
      user: { id: userId, username: name || username },
      token: json.data.token,
    }
  } catch (err) {
    return { error: `连接 ParseFlow 失败: ${err.message}` }
  }
}

/** 调 PF token/verify，结果缓存 120s；返回 userId 或 null */
export const verifyExternalToken = async (token) => {
  if (!token || !isParseFlowMode()) return null
  const hit = verifyCache.get(token)
  if (hit && hit.expireAt > Date.now()) return hit.userId

  try {
    const { res, json } = await pfFetch('/api/external-auth/token/verify', {
      body: clientBody({ token }),
    })
    if (!res.ok || !json.data?.valid) {
      verifyCache.delete(token)
      return null
    }
    const userId = String(json.data.userId ?? json.data.uid ?? '')
    if (!userId) {
      verifyCache.delete(token)
      return null
    }
    verifyCache.set(token, { userId, expireAt: Date.now() + VERIFY_TTL })
    saveUserToken(userId, token, json.data.username)
    return userId
  } catch {
    verifyCache.delete(token)
    return null
  }
}

/** 设备授权：发起 */
export const startDeviceAuth = async (deviceName = 'chat-deepseek') => {
  if (!isParseFlowMode()) return { error: 'ParseFlow 账号模式未配置' }
  const { res, json } = await pfFetch('/api/external-auth/start', {
    body: clientBody({ deviceName }),
  })
  if (!res.ok || !json.data?.device_code) {
    return { error: json.message || '发起设备授权失败' }
  }
  const d = json.data
  deviceCodes.set(d.device_code, {
    expiresAt: Date.now() + (d.expires_in || 300) * 1000,
    interval: d.interval || 3,
  })
  return {
    deviceCode: d.device_code,
    userCode: d.user_code,
    verifyUrl: `${PF.base}${d.verification_path || '/user?tab=extauth'}`,
    interval: d.interval || 3,
    expiresIn: d.expires_in || 300,
    authCost: d.auth_cost ?? 0,
    firstFree: Boolean(d.first_free),
    freePerDay: d.free_per_day ?? 0,
  }
}

/** 设备授权：轮询一次，返回 { status, ... } */
export const pollDeviceAuth = async (deviceCode) => {
  if (!isParseFlowMode()) return { error: 'ParseFlow 账号模式未配置' }
  if (!deviceCodes.has(deviceCode)) return { error: '授权会话不存在或已过期' }
  const { res, json } = await pfFetch('/api/external-auth/poll', {
    body: clientBody({ deviceCode }),
  })
  const d = json.data || {}
  if (res.status === 410 || res.status === 403) {
    if (d.status === 'expired' || d.status === 'used') deviceCodes.delete(deviceCode)
    return { status: d.status || 'expired', message: json.message || d.status }
  }
  if (!res.ok) return { status: 'error', message: json.message || `HTTP ${res.status}` }
  if (d.status === 'authorized') {
    deviceCodes.delete(deviceCode)
    const userId = String(d.user?.id ?? d.user?.uid ?? '')
    if (d.sessionToken) {
      saveUserToken(userId, d.sessionToken)
      verifyCache.set(d.sessionToken, { userId, expireAt: Date.now() + VERIFY_TTL })
    }
    return {
      status: 'authorized',
      user: { id: userId, username: d.user?.username || '' },
      token: d.sessionToken,
      apiKey: d.apiKey?.secret || '',
    }
  }
  if (d.status === 'slow_down') deviceCodes.set(deviceCode, {
    ...deviceCodes.get(deviceCode),
    interval: (deviceCodes.get(deviceCode).interval || 3) + 2,
  })
  return { status: d.status || 'pending', interval: d.interval, message: json.message }
}

/** 注入到 server/store.mjs 的云端 KV 适配器 */
export const createCloudStore = () => ({
  /** 统计当前用户云端已用容量（累加 PF KV 键大小），上限 100MB/号 */
  async usage({ userId }) {
    const token = getTokenByUser(userId)
    if (!token) {
      const err = new Error('登录已失效，请重新登录')
      err.status = 401
      throw err
    }
    const headers = {
      'X-Client-Id': PF.clientId,
      ...(PF.clientSecret ? { 'X-Client-Secret': PF.clientSecret } : {}),
      Authorization: `Bearer ${token}`,
    }
    const { res, json } = await pfFetch('/api/external-auth/cloud/sessions', { method: 'GET', headers })
    if (!res.ok) {
      const err = new Error(json.message || `查询容量失败 (HTTP ${res.status})`)
      err.status = 502
      throw err
    }
    const keys = json.data?.keys || []
    const usedBytes = keys.reduce((sum, k) => sum + (Number(k.size) || 0), 0)
    const limitMB = 50
    const usedMB = Math.round((usedBytes / 1024 / 1024) * 10000) / 10000
    return {
      usedBytes,
      usedMB,
      limitMB,
      percent: Math.min(100, Math.round((usedBytes / (limitMB * 1024 * 1024)) * 10000) / 100),
      count: keys.length,
    }
  },

  async handle({ method, path, userId, body }) {
    const token = getTokenByUser(userId)
    if (!token) {
      const err = new Error('登录已失效，请重新登录')
      err.status = 401
      throw err
    }
    const m = /^\/sessions(?:\/([A-Za-z0-9_-]+))?$/.exec(path || '')
    if (!m) {
      const err = new Error(`不支持的云同步路径: ${path}`)
      err.status = 400
      throw err
    }
    const headers = {
      'X-Client-Id': PF.clientId,
      ...(PF.clientSecret ? { 'X-Client-Secret': PF.clientSecret } : {}),
      Authorization: `Bearer ${token}`,
    }
    const basePath = '/api/external-auth/cloud/sessions'
    const itemPath = m[1] ? `${basePath}/${m[1]}` : basePath
    const { res, json } = await pfFetch(itemPath, {
      method,
      headers,
      ...(method === 'PUT' ? { body: { value: body } } : {}),
    })
    if (!res.ok) {
      const err = new Error(json.message || `云端存储请求失败 (HTTP ${res.status})`)
      err.status = res.status === 401 ? 401 : 502
      throw err
    }
    if (method === 'GET' && !m[1]) {
      const keys = (json.data?.keys || []).map((k) => k.key)
      const sessions = await Promise.all(keys.map(async (id) => {
        const { res: r, json: j } = await pfFetch(`${basePath}/${id}`, { method: 'GET', headers })
        return r.ok ? (j.data?.value || null) : null
      }))
      return { sessions: sessions.filter(Boolean) }
    }
    if (method === 'GET') return { session: json.data?.value || null }
    return { ok: true }
  },
})
