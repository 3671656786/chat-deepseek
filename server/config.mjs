import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DATA_DIR = process.env.DATA_DIR || join(root, 'server', 'data')
export const DIST_DIR = join(root, 'dist')

mkdirSync(DATA_DIR, { recursive: true })

const loadJson = (file, fallback) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

export const config = {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '127.0.0.1',
  /** 默认上游 API（未传自定义 Provider 时使用） */
  defaultProvider: loadJson(join(DATA_DIR, 'provider.json'), {
    template: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    protocol: 'anthropic',
    model: 'deepseek-flash',
  }),
  /** 云端保存对接的外部项目 API 地址，留空表示尚未配置 */
  cloudApiBaseUrl: process.env.CLOUD_API_BASE_URL || '',
  /** JWT 签名密钥，自动生成并持久化到数据目录 */
  secret: (() => {
    if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET
    const file = join(DATA_DIR, '.secret')
    if (existsSync(file)) return readFileSync(file, 'utf8').trim()
    const secret = randomBytes(32).toString('hex')
    writeFileSync(file, secret, { mode: 0o600 })
    return secret
  })(),
}

export const USERS_FILE = join(DATA_DIR, 'users.json')
export const saveJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2))
