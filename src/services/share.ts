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

const request = async (path: string, init: RequestInit, token: string) => {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  })
  const data = (await response.json().catch(() => ({}))) as SharePayload & {
    shares?: ShareItem[]
    error?: { message?: string }
  }
  if (!response.ok) {
    handleUnauthorized(path, response.status, data.error?.message)
  }
  return data
}

export const listShares = async (token: string) =>
  (await request('/api/shares', { method: 'GET' }, token)).shares || []

export const createShare = async (token: string, sessions: unknown[]) =>
  request('/api/shares', { method: 'POST', body: JSON.stringify({ sessions }) }, token)

export const deleteShare = async (token: string, id: string) =>
  request(`/api/shares/${encodeURIComponent(id)}`, { method: 'DELETE' }, token)

export const shareUrl = (id: string) => `${window.location.origin}/s/${id}`
