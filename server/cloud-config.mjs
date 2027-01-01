import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR, config } from './config.mjs'

/** 云端配置（API Key + 自定义模型/推理等设置）：AES-256-GCM 加密，按用户隔离保存 */
const FILE = join(DATA_DIR, 'cloud-configs.json')
const USER_RE = /^[A-Za-z0-9_-]{1,128}$/
const CIPHER_KEY = createHash('sha256').update(config.secret).digest()
const MAX_PLAIN_BYTES = 200 * 1024

const safeUser = (userId) => {
  const id = String(userId || '')
  if (!USER_RE.test(id)) {
    const err = new Error('无效用户标识')
    err.status = 400
    throw err
  }
  return id
}

const load = () => {
  try {
    const data = JSON.parse(readFileSync(FILE, 'utf8'))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch {
    return {}
  }
}

const save = (data) => {
  if (Object.keys(data).length === 0) {
    try { unlinkSync(FILE) } catch {}
    return
  }
  writeFileSync(FILE, JSON.stringify(data, null, 2), { mode: 0o600 })
}

const encrypt = (plain) => {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', CIPHER_KEY, iv)
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }
}

const decrypt = (rec) => {
  const decipher = createDecipheriv('aes-256-gcm', CIPHER_KEY, Buffer.from(rec.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(rec.tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(rec.data, 'base64')), decipher.final()]).toString('utf8')
}

const sanitize = (input) => {
  const data = input && typeof input === 'object' ? input : {}
  const providers = Array.isArray(data.providers)
    ? data.providers.slice(0, 50).map((p) => ({
        id: String(p?.id || '').slice(0, 80),
        name: String(p?.name || '').slice(0, 80),
        template: String(p?.template || 'custom').slice(0, 80),
        protocol: p?.protocol === 'anthropic' ? 'anthropic' : 'openai',
        baseUrl: String(p?.baseUrl || '').slice(0, 500),
        apiKey: String(p?.apiKey || '').slice(0, 1000),
        models: Array.isArray(p?.models) ? p.models.slice(0, 100).map((m) => String(m).slice(0, 120)) : [],
        builtin: Boolean(p?.builtin),
      })).filter((p) => p.id)
    : undefined
  return {
    apiKey: typeof data.apiKey === 'string' ? data.apiKey.trim().slice(0, 1000) : '',
    ...(providers ? { providers } : {}),
    ...(typeof data.activeProviderId === 'string' ? { activeProviderId: data.activeProviderId.slice(0, 80) } : {}),
    ...(typeof data.activeModel === 'string' ? { activeModel: data.activeModel.slice(0, 120) } : {}),
    ...(['low', 'high', 'max'].includes(data.reasoningEffort) ? { reasoningEffort: data.reasoningEffort } : {}),
    ...(typeof data.thinking === 'boolean' ? { thinking: data.thinking } : {}),
    ...(typeof data.search === 'boolean' ? { search: data.search } : {}),
    ...(typeof data.safetyCheck === 'boolean' ? { safetyCheck: data.safetyCheck } : {}),
  }
}

export const saveCloudConfig = (userId, payload) => {
  const data = load()
  const id = safeUser(userId)
  const plain = JSON.stringify(sanitize(payload))
  if (Buffer.byteLength(plain) > MAX_PLAIN_BYTES) {
    const err = new Error('云端配置过大')
    err.status = 413
    throw err
  }
  data[id] = encrypt(plain)
  save(data)
}

export const getCloudConfigBytes = (userId) => {
  const rec = load()[safeUser(userId)]
  return rec ? Buffer.byteLength(JSON.stringify(rec), 'utf8') : 0
}

export const getCloudConfig = (userId) => {
  const rec = load()[safeUser(userId)]
  if (!rec) {
    return null
  }
  try {
    return JSON.parse(decrypt(rec))
  } catch {
    return null
  }
}

export const deleteCloudConfig = (userId) => {
  const data = load()
  delete data[safeUser(userId)]
  save(data)
}
