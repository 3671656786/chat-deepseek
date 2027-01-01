import { deleteCloudSession, fetchCloudSessions, saveCloudSession } from '../account.js'
import { useSettings } from '../settings.js'
import * as db from './db.js'
import type { Session, SessionSummary } from './types.js'

const inflight = new Set<string>()

const canSync = () => {
  const { accountToken, cloudSync } = useSettings.getState()
  return cloudSync && accountToken ? accountToken : ''
}

/** 本地会话保存成功后增量上传，失败不打断本地保存 */
export const uploadCloudSession = async (session: Session) => {
  const token = canSync()
  if (!token || inflight.has(session.id)) {
    return
  }
  inflight.add(session.id)
  try {
    await saveCloudSession(token, session.id, session)
  } catch {
    // 401 已由 handleUnauthorized 提示；其余失败静默，避免刷屏
  } finally {
    inflight.delete(session.id)
  }
}

export const removeCloudSession = async (id: string) => {
  const token = canSync()
  if (!token) {
    return
  }
  try {
    await deleteCloudSession(token, id)
  } catch {
    // 忽略云端删除失败
  }
}

/** 开启云端保存时：先上传全部本地会话，再拉取云端会话合并到本地 */
export const syncCloudSessions = async (localSummaries: SessionSummary[]) => {
  const token = canSync()
  if (!token) {
    throw new Error('请先登录并开启云端保存')
  }
  const data = await fetchCloudSessions(token)
  const remote = Array.isArray(data.sessions) ? (data.sessions as Session[]) : []

  const localSessions = (await Promise.all(localSummaries.map((s) => db.loadSession(s.id))))
    .filter((s): s is Session => Boolean(s))
  for (const session of localSessions) {
    await saveCloudSession(token, session.id, session)
  }
  const localMap = new Map(localSessions.map((s) => [s.id, s]))
  let pulled = 0
  for (const session of remote) {
    if (!session || typeof session.id !== 'string') {
      continue
    }
    const local = localMap.get(session.id)
    if (!local || (session.updatedAt || 0) > (local.updatedAt || 0)) {
      await db.saveSession(session)
      pulled += 1
    }
  }
  return { uploaded: localSessions.length, pulled }
}
