import { create } from 'zustand'

export type CloudSyncPhase = 'idle' | 'downloading' | 'uploading' | 'done' | 'error'

export type CloudSyncError = {
  message: string
  code?: string
  quota?: boolean
}

type CloudSyncState = {
  /** 是否有批量同步正在执行 */
  active: boolean
  /** 是否在界面上展示进度面板（后台轮询不打扰用户） */
  visible: boolean
  phase: CloudSyncPhase
  processed: number
  total: number
  bytesProcessed: number
  bytesTotal: number
  currentTitle: string
  error: CloudSyncError | null
  /** 每次同步完成递增，供账号面板刷新容量 */
  completion: number
  finishedAt: number
}

const INITIAL: CloudSyncState = {
  active: false,
  visible: false,
  phase: 'idle',
  processed: 0,
  total: 0,
  bytesProcessed: 0,
  bytesTotal: 0,
  currentTitle: '',
  error: null,
  completion: 0,
  finishedAt: 0,
}

/** 全球云端数据同步进度：上传 / 下载 / 同步中实时更新对话数与百分比 */
export const useCloudSyncState = create<CloudSyncState>(() => ({ ...INITIAL }))

const set = (partial: Partial<CloudSyncState>) => useCloudSyncState.setState(partial)

export const beginCloudSync = (phase: 'downloading' | 'uploading', visible: boolean, total = 0, totalBytes = 0) => {
  set({
    active: true,
    visible,
    phase,
    processed: 0,
    total,
    bytesProcessed: 0,
    bytesTotal: totalBytes,
    currentTitle: '',
    error: null,
    finishedAt: 0,
  })
}

export const updateCloudSync = (partial: Partial<CloudSyncState>) => {
  set(partial)
}

export const finishCloudSync = (error?: CloudSyncError | null) => {
  const current = useCloudSyncState.getState()
  if (error) {
    set({
      active: false,
      phase: 'error',
      error,
      visible: current.visible || Boolean(error.quota),
      finishedAt: Date.now(),
    })
    return
  }
  set({
    active: false,
    phase: 'done',
    error: null,
    processed: current.total,
    bytesProcessed: Math.max(current.bytesProcessed, current.bytesTotal),
    finishedAt: Date.now(),
    completion: current.completion + 1,
  })
}

export const dismissCloudSyncStatus = () => {
  const current = useCloudSyncState.getState()
  if (current.active) {
    return
  }
  set({ ...INITIAL, completion: current.completion })
}

export const resetCloudSyncState = () => {
  const current = useCloudSyncState.getState()
  set({ ...INITIAL, completion: current.completion })
}
