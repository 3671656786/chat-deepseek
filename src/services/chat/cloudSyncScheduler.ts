import { useSettings } from '../settings.js'
import { pullCloudSessions, syncCloudSessions, type SyncResult } from './cloudSync.js'
import { refreshSessions, reloadSession, useChatStore } from './store.js'

const INTERVAL_MS = 15000
let running = false

/** 拉取云端较新的会话后刷新本机列表与当前打开的会话 */
export const applyPulledSessions = async (pulled: number) => {
  if (pulled <= 0) {
    return
  }
  await refreshSessions()
  const activeId = useChatStore.getState().activeId
  if (activeId) {
    await reloadSession(activeId)
  }
}

/** 从云端拉取较新的会话并合并到本机，用于跨设备同步（后台轮询，不展示进度面板） */
export const pullAndApplyCloudSessions = async (token?: string | null) => {
  const auth = token ?? useSettings.getState().accountToken
  if (!auth || running) {
    return 0
  }
  running = true
  try {
    const { pulled } = await pullCloudSessions(auth, { visible: false, stream: false })
    await applyPulledSessions(pulled)
    return pulled
  } catch {
    return 0
  } finally {
    running = false
  }
}

/** 手动「立即同步」：全量增量同步并展示进度面板 */
export const syncNow = async (): Promise<SyncResult | null> => {
  const token = useSettings.getState().accountToken
  if (!token) {
    return null
  }
  const result = await syncCloudSessions(token, { visible: true })
  await applyPulledSessions(result.pulled)
  return result
}

/** 登录后启动：定时轮询 + 窗口聚焦/切回时拉取（云端保存始终开启，不可关闭） */
export const bindCloudSync = () => {
  const timer = setInterval(() => {
    // 页面不可见时跳过轮询，切回页面时由 visibilitychange 立即补拉
    if (document.visibilityState === 'visible') {
      void pullAndApplyCloudSessions()
    }
  }, INTERVAL_MS)
  const onVisible = () => {
    if (document.visibilityState === 'visible') {
      void pullAndApplyCloudSessions()
    }
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onVisible)
  }
}
