import { setAccount } from './settings.js'

const jsonRequest = async (path: string, body?: unknown, token?: string | null) => {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = (await response.json().catch(() => ({}))) as {
    user?: { id: string; username: string }
    token?: string
    error?: { message?: string }
  }
  if (!response.ok) {
    throw new Error(data.error?.message || `HTTP ${response.status}`)
  }
  return data
}

export const registerAccount = async (username: string, password: string) => {
  const data = await jsonRequest('/api/auth/register', { username, password })
  if (data.token && data.user) {
    setAccount(data.token, data.user)
  }
  return data.user
}

export const loginAccount = async (username: string, password: string) => {
  const data = await jsonRequest('/api/auth/login', { username, password })
  if (data.token && data.user) {
    setAccount(data.token, data.user)
  }
  return data.user
}

export const logoutAccount = () => setAccount(null, null)

/** 云端会话列表；外部云端 API 未配置时会返回 501，由调用方提示「待接入」 */
export const fetchCloudSessions = async (token: string) =>
  jsonRequest('/api/cloud/sessions', undefined, token)
