import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { config, USERS_FILE, saveJson } from './config.mjs'
import { loadUsers } from './store.mjs'
import { isParseFlowMode, externalAuth, verifyExternalToken, getExternalUser } from './parseflow.mjs'

const TOKEN_TTL = 7 * 24 * 60 * 60 * 1000

const b64url = (input) => Buffer.from(input).toString('base64url')

const hashPassword = (password, salt = randomBytes(16).toString('hex')) => {
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

const verifyPassword = (password, stored) => {
  const [salt, hash] = String(stored || '').split(':')
  if (!salt || !hash) return false
  const actual = scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export const signToken = (userId) => {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = b64url(
    JSON.stringify({ sub: userId, exp: Date.now() + TOKEN_TTL, iat: Date.now() })
  )
  const sig = createHmac('sha256', config.secret)
    .update(`${header}.${payload}`)
    .digest('base64url')
  return `${header}.${payload}.${sig}`
}

export const verifyToken = async (token) => {
  if (isParseFlowMode()) {
    return verifyExternalToken(token)
  }
  const parts = String(token || '').split('.')
  if (parts.length !== 3) return null
  const [header, payload, sig] = parts
  const expected = createHmac('sha256', config.secret)
    .update(`${header}.${payload}`)
    .digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return null
    return data.sub
  } catch {
    return null
  }
}

export const extractBearer = (req) => {
  const auth = req.headers.authorization || ''
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
}

export const register = async (username, password) => {
  if (isParseFlowMode()) {
    return { error: 'ParseFlow 模式下不支持本地注册，请前往 ParseFlow 注册账号并绑定外部应用' }
  }
  const name = String(username || '').trim()
  const pass = String(password || '')
  if (!/^[a-zA-Z0-9_-]{3,32}$/.test(name)) {
    return { error: '用户名需为 3-32 位字母、数字、下划线或连字符' }
  }
  if (pass.length < 6 || pass.length > 128) {
    return { error: '密码长度需为 6-128 位' }
  }
  const users = loadUsers()
  if (users.some((u) => u.username.toLowerCase() === name.toLowerCase())) {
    return { error: '用户名已存在' }
  }
  const user = {
    id: `usr_${randomBytes(8).toString('hex')}`,
    username: name,
    passwordHash: hashPassword(pass),
    createdAt: Date.now(),
  }
  users.push(user)
  saveJson(USERS_FILE, users)
  return { user: { id: user.id, username: user.username }, token: signToken(user.id) }
}

export const login = async (username, password) => {
  if (isParseFlowMode()) {
    return externalAuth('login', username, password)
  }
  const name = String(username || '').trim()
  const pass = String(password || '')
  const users = loadUsers()
  const user = users.find((u) => u.username.toLowerCase() === name.toLowerCase())
  if (!user || !verifyPassword(pass, user.passwordHash)) {
    return { error: '用户名或密码错误' }
  }
  return { user: { id: user.id, username: user.username }, token: signToken(user.id) }
}

export const getUserById = (id) => {
  if (isParseFlowMode()) {
    return getExternalUser(id)
  }
  const user = loadUsers().find((u) => u.id === id)
  return user ? { id: user.id, username: user.username, createdAt: user.createdAt } : null
}
