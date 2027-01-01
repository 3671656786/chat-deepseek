import { useSettings } from '../settings.js'
import { pullCloudSessions } from './cloudSync.js'
import { ensureSessionLoaded, refreshSessions, useChatStore } from './store.js'

const INTERVAL_MS = 15000
let running = false

/** 从云端拉取较新的会话并合并到本机，用于跨设备同步 */
export const pullAndApplyCloudSessions = async (token?: string | null) => {
  const auth = token ?? useSettings.getState().accountToken
  if (!auth || running) {
    return 0
  }
  running = true
  try {
    const { pulled } = await pullCloudSessions(auth)
    if (pulled > 0) {
      await refreshSessions()
      const activeId = useChatStore.getState().activeId
      if (activeId) {
        await ensureSessionLoaded(activeId)
      }
    }
    return pulled
  } catch {
    return 0
  } finally {
    running = false
  }
}

/** 开启云端保存后启动：立即拉取 + 定时轮询 + 窗口聚焦/切回时拉取 */
export const bindCloudSync = () => {
  void pullAndApplyCloudSessions()
  const timer = setInterval(() => void pullAndApplyCloudSessions(), INTERVAL_MS)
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
