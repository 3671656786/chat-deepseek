import { deleteCloudSession, fetchCloudSessions, saveCloudSession } from '../account.js'
import { useSettings } from '../settings.js'
import * as db from './db.js'
import type { Session, SessionSummary } from './types.js'

const inflight = new Set<string>()

const currentToken = () => useSettings.getState().accountToken

/** 本地会话保存成功后实时上传，失败不打断本地保存 */
export const uploadCloudSession = async (session: Session) => {
  const token = useSettings.getState().accountToken
  if (!token || !useSettings.getState().cloudSync || inflight.has(session.id)) {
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
  const token = currentToken()
  if (!token || !useSettings.getState().cloudSync) {
    return
  }
  try {
    await deleteCloudSession(token, id)
  } catch {
    // 忽略云端删除失败
  }
}

/** 拉取云端会话并合并到本机：云端较新才覆盖本地，返回是否有变更 */
export const pullCloudSessions = async (token: string) => {
  const data = await fetchCloudSessions(token)
  const remote = Array.isArray(data.sessions) ? (data.sessions as Session[]) : []
  const summaries = await db.loadSessionSummaries()
  const localMap = new Map(summaries.map((s) => [s.id, s]))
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
  return { pulled, remote }
}

/** 全量双向同步：显式传 token（不依赖 cloudSync 开关），用于首次开启与补传 */
export const syncCloudSessions = async (token: string, localSummaries: SessionSummary[]) => {
  const { remote } = await pullCloudSessions(token)
  const remoteMap = new Map(remote
    .filter((s) => s && typeof s.id === 'string')
    .map((s) => [s.id, s]))
  const localSessions = (await Promise.all(localSummaries.map((s) => db.loadSession(s.id))))
    .filter((s): s is Session => Boolean(s))
  let uploaded = 0
  for (const session of localSessions) {
    const remoteSession = remoteMap.get(session.id)
    if (remoteSession && (remoteSession.updatedAt || 0) > (session.updatedAt || 0)) {
      continue
    }
    await saveCloudSession(token, session.id, session)
    uploaded += 1
  }
  return { uploaded, pulled: 0 }
}
