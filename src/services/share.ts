import { handleUnauthorized } from './account.js'

export type ShareItem = {
  id: string
  createdAt: number
  expiresAt: number
  count: number
  title: string
}

export type SharePayload = {
  id: string
  createdAt: number
  expiresAt: number
  count: number
}

export type SharedFile = {
  name: string
  size: number
  isImage: boolean
}

export type SharedBlock = {
  type: string
  text?: string
  thinking?: string
  startedAt?: number
  endedAt?: number
  elapsedSeconds?: number
}

export type SharedMessage = {
  id: string
  role: 'user' | 'assistant'
  content?: string
  files?: SharedFile[]
  blocks?: SharedBlock[]
  createdAt: number
}

export type PublicShare = {
  id: string
  username: string
  createdAt: number
  expiresAt: number
  sessions: Array<{
    id: string
    title: string
    createdAt: number
    updatedAt: number
    messages: SharedMessage[]
  }>
}

const request = async (path: string, init: RequestInit, token: string) => {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers || {}),
    },
  })
  const data = (await response.json().catch(() => ({}))) as SharePayload & {
    shares?: ShareItem[]
    share?: PublicShare
    error?: { message?: string }
  }
  if (!response.ok) {
    if (path.startsWith('/api/public/')) {
      throw new Error(data.error?.message || `HTTP ${response.status}`)
    }
    handleUnauthorized(path, response.status, data.error?.message)
  }
  return data
}

export const listShares = async (token: string) =>
  (await request('/api/shares', { method: 'GET' }, token)).shares || []

export const createShare = async (token: string, sessions: unknown[], username = '') =>
  request('/api/shares', { method: 'POST', body: JSON.stringify({ sessions, username }) }, token)

export const deleteShare = async (token: string, id: string) =>
  request(`/api/shares/${encodeURIComponent(id)}`, { method: 'DELETE' }, token)

export const fetchPublicShare = async (id: string) =>
  (await request(`/api/public/shares/${encodeURIComponent(id)}`, { method: 'GET' }, '')).share || null

export const shareUrl = (id: string) => `${window.location.origin}/share/${id}`
