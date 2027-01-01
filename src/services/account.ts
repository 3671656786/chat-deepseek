import { setAccount, type AccountUser, type CloudConfigPayload } from './settings.js'

export { setAccount } from './settings.js'

type JsonRecord = Record<string, unknown>

/** 登录失效事件：任何云端/分享接口返回 401 时触发，清除本地账号并提示重登 */
export const AUTH_EXPIRED_EVENT = 'chat-demo:auth-expired'

export class AuthExpiredError extends Error {
  constructor(message = '登录已失效，请重新登录') {
    super(message)
    this.name = 'AuthExpiredError'
  }
}

/** 带状态码与业务错误码的请求错误，便于上层区分配额超限等情况 */
export class HttpError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

/** 区分「账号密码错误（登录接口 401）」与「Token 失效（其他接口 401）」 */
export const handleUnauthorized = (path: string, status: number, message?: string, code?: string): never => {
  if (status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
    setAccount(null, null)
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT))
    throw new AuthExpiredError()
  }
  throw new HttpError(message || `HTTP ${status}`, status, code)
}

const readError = (data: JsonRecord) => {
  const raw = data.error
  if (typeof raw === 'string') {
    return { message: raw, code: undefined as string | undefined }
  }
  if (raw && typeof raw === 'object') {
    const record = raw as { message?: unknown; code?: unknown }
    return {
      message: typeof record.message === 'string' ? record.message : '',
      code: typeof record.code === 'string' ? record.code : undefined,
    }
  }
  return { message: '', code: undefined as string | undefined }
}

export const jsonRequest = async (
  path: string,
  body?: unknown,
  token?: string | null,
  method?: string,
  signal?: AbortSignal
): Promise<JsonRecord> => {
  const httpMethod = method || (body ? 'POST' : 'GET')
  const response = await fetch(path, {
    method: httpMethod,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    ...(signal ? { signal } : {}),
  })
  const data = (await response.json().catch(() => ({}))) as JsonRecord
  if (!response.ok) {
    const { message, code } = readError(data)
    handleUnauthorized(path, response.status, message, code)
  }
  return data
}

const str = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback
const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' ? value : fallback

export type AuthResult = { user: AccountUser; token: string }

export const registerAccount = async (username: string, password: string): Promise<AuthResult> => {
  const data = await jsonRequest('/api/auth/register', { username, password })
  const token = str(data.token)
  const user = data.user as AccountUser | undefined
  if (!token || !user) {
    throw new Error('注册响应格式异常')
  }
  return { token, user }
}

export const loginAccount = async (username: string, password: string): Promise<AuthResult> => {
  const data = await jsonRequest('/api/auth/login', { username, password })
  const token = str(data.token)
  const user = data.user as AccountUser | undefined
  if (!token || !user) {
    throw new Error('登录响应格式异常')
  }
  return { token, user }
}

export const fetchMe = async (token: string) => {
  const data = await jsonRequest('/api/auth/me', undefined, token)
  return (data.user as AccountUser | null) || null
}

/** 云端会话列表；外部云端 API 未配置时会返回 501，由调用方提示「待接入」 */
export const fetchCloudSessions = async (token: string) =>
  jsonRequest('/api/cloud/sessions', undefined, token)

export const fetchCloudSessionsManifest = async (token: string, signal?: AbortSignal) =>
  jsonRequest('/api/cloud/sessions/manifest', undefined, token, 'GET', signal)

export const fetchCloudSession = async (token: string, id: string, signal?: AbortSignal) =>
  jsonRequest(`/api/cloud/sessions/${encodeURIComponent(id)}`, undefined, token, 'GET', signal)

export const saveCloudSession = async (token: string, id: string, session: unknown) =>
  jsonRequest(`/api/cloud/sessions/${encodeURIComponent(id)}`, session, token, 'PUT')

export const deleteCloudSession = async (token: string, id: string) =>
  jsonRequest(`/api/cloud/sessions/${encodeURIComponent(id)}`, undefined, token, 'DELETE')

export const deleteAllCloudSessions = async (token: string) =>
  jsonRequest('/api/cloud/sessions', undefined, token, 'DELETE')

export type CloudUsage = {
  usedBytes: number
  usedMB: number
  limitMB: number
  percent: number
  count: number
  sessionsBytes: number
  dataBytes: number
}

export const fetchCloudUsage = async (token: string): Promise<CloudUsage> => {
  const data = await jsonRequest('/api/cloud/usage', undefined, token)
  return {
    usedBytes: num(data.usedBytes),
    usedMB: num(data.usedMB),
    limitMB: num(data.limitMB, 50),
    percent: num(data.percent),
    count: num(data.count),
    sessionsBytes: num(data.sessionsBytes),
    dataBytes: num(data.dataBytes),
  }
}

export type CloudConfig = CloudConfigPayload & {
  providers?: CloudConfigPayload['providers']
}

export const fetchCloudConfig = async (token: string) =>
  (await jsonRequest('/api/cloud/config', undefined, token)).config as CloudConfig | null

export const saveCloudConfig = async (token: string, config: CloudConfig) =>
  jsonRequest('/api/cloud/config', config, token, 'PUT')

export const deleteCloudConfig = async (token: string) =>
  jsonRequest('/api/cloud/config', undefined, token, 'DELETE')

export type AuthConfig = {
  authMode: 'local' | 'parseflow'
  parseflowEnabled: boolean
  signupUrl: string
  deviceAuthEnabled: boolean
}

export const fetchAuthConfig = async (): Promise<AuthConfig> => {
  const data = await jsonRequest('/api/auth/config')
  return {
    authMode: data.authMode === 'parseflow' ? 'parseflow' : 'local',
    parseflowEnabled: Boolean(data.parseflowEnabled),
    signupUrl: str(data.signupUrl, 'https://api.xiaoqirui.top/'),
    deviceAuthEnabled: Boolean(data.deviceAuthEnabled),
  }
}

export type DeviceStart = {
  deviceCode: string
  userCode: string
  verifyUrl: string
  interval: number
  expiresIn: number
}

export const startDeviceAuth = async (): Promise<DeviceStart> => {
  const data = await jsonRequest('/api/pf-auth/start', { deviceName: 'chat-deepseek' })
  return {
    deviceCode: str(data.deviceCode),
    userCode: str(data.userCode),
    verifyUrl: str(data.verifyUrl),
    interval: num(data.interval, 3),
    expiresIn: num(data.expiresIn, 300),
  }
}

export type DevicePoll = {
  status: string
  user?: { id: string; username: string }
  token?: string
  message?: string
  interval?: number
}

export const pollDeviceAuth = async (deviceCode: string): Promise<DevicePoll> => {
  const response = await fetch(
    `/api/pf-auth/wait?device=${encodeURIComponent(deviceCode)}`,
    { method: 'POST' }
  )
  const data = (await response.json().catch(() => ({}))) as DevicePoll & {
    error?: { message?: string }
  }
  if (!response.ok && data.status !== 'expired' && data.status !== 'used') {
    throw new Error(data.error?.message || `HTTP ${response.status}`)
  }
  return data
}
