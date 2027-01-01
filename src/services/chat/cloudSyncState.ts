import { create } from 'zustand'

/** 全局云端数据同步中状态，用于登录新设备时的进度提示 */
export const useCloudSyncState = create(() => ({ syncing: false }))

export const setCloudSyncing = (syncing: boolean) => useCloudSyncState.setState({ syncing })

/** 用户主动关闭过自动同步的账号 ID 集合（本地保存，重载后仍尊重用户选择） */
const DISMISS_PREFIX = 'chat-demo:cloud-auto-dismissed:'

export const isAutoSyncDismissed = (userId?: string | null) => {
  if (!userId) {
    return false
  }
  try {
    return localStorage.getItem(DISMISS_PREFIX + userId) === '1'
  } catch {
    return false
  }
}

export const dismissAutoSync = (userId?: string | null) => {
  if (!userId) {
    return
  }
  try {
    localStorage.setItem(DISMISS_PREFIX + userId, '1')
  } catch {
    // 存储不可用时只在当前会话生效
  }
}
