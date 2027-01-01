import {
  AuthExpiredError,
  HttpError,
  deleteAllCloudSessions,
  deleteCloudSession,
  fetchCloudSession,
  fetchCloudSessions,
  fetchCloudSessionsManifest,
  handleUnauthorized,
  saveCloudSession,
} from '../account.js'
import { useSettings } from '../settings.js'
import { readServerSentEvents } from '../api/sse.js'
import * as db from './db.js'
import {
  beginCloudSync,
  finishCloudSync,
  updateCloudSync,
} from './cloudSyncState.js'
import { toSessionSummary, type Session, type SessionSummary } from './types.js'

const SYNC_STREAM_URL = '/api/cloud/sessions?stream=1'

type AccountContext = { token: string; userId: string }

const captureContext = (token = useSettings.getState().accountToken): AccountContext | null => {
  const state = useSettings.getState()
  if (!token || token !== state.accountToken || !state.accountUser?.id) {
    return null
  }
  return { token, userId: state.accountUser.id }
}

const isSameAccount = (ctx: AccountContext) => {
  const state = useSettings.getState()
  return state.accountToken === ctx.token && state.accountUser?.id === ctx.userId
}

const assertAccount = (ctx: AccountContext, signal?: AbortSignal) => {
  if (signal?.aborted) {
    const err = new Error('同步已取消')
    err.name = 'AbortError'
    throw err
  }
  if (!isSameAccount(ctx)) {
    const err = new Error('账号已切换，停止同步')
    err.name = 'AbortError'
    throw err
  }
}

const isAbortError = (error: unknown) =>
  error instanceof Error && (error.name === 'AbortError' || error.name === 'AuthExpiredError')

const toSyncError = (error: unknown) => {
  if (error instanceof HttpError && (error.status === 413 || error.code === 'QUOTA_EXCEEDED')) {
    return { message: error.message || '云端存储空间不足', code: 'QUOTA_EXCEEDED', quota: true }
  }
  if (error instanceof AuthExpiredError) {
    return { message: '登录已失效，请重新登录', code: 'UNAUTHORIZED' }
  }
  return {
    message: error instanceof Error ? error.message : String(error),
    ...(error instanceof HttpError && error.code ? { code: error.code } : {}),
  }
}

/** 当前账号的云端版本水位：会话 id -> updatedAt，用于增量判断，避免每次全量上传 */
const remoteVersions = new Map<string, number>()
const inflight = new Map<string, Promise<void>>()
const pendingUploads = new Map<string, Session>()
let batchController: AbortController | null = null
let batchTask: Promise<SyncResult> | null = null
let batchContext: AccountContext | null = null

export type SyncResult = {
  pulled: number
  uploaded: number
  remoteTotal: number
  skipped: number
}

const EMPTY_RESULT: SyncResult = { pulled: 0, uploaded: 0, remoteTotal: 0, skipped: 0 }

/** 退出登录 / 切换账号时中止批量同步并清空水位缓存 */
export const resetCloudSync = () => {
  batchController?.abort()
  batchController = null
  batchTask = null
  batchContext = null
  remoteVersions.clear()
  inflight.clear()
  pendingUploads.clear()
}

export const hasActiveSync = () => Boolean(batchTask)

/** 单条会话保存后实时上传；同一会话正在上传时只保留最新版本，完成后补传 */
export const uploadCloudSession = async (session: Session) => {
  const ctx = captureContext()
  if (!ctx) {
    return
  }
  if (inflight.has(session.id)) {
    pendingUploads.set(session.id, session)
    return
  }
  const task = (async () => {
    try {
      await saveCloudSession(ctx.token, session.id, session)
      if (isSameAccount(ctx)) {
        remoteVersions.set(session.id, session.updatedAt || 0)
      }
    } catch (error) {
      if (error instanceof HttpError && (error.status === 413 || error.code === 'QUOTA_EXCEEDED')) {
        finishCloudSync(toSyncError(error))
      }
      // 401 已由 handleUnauthorized 提示；其余失败静默，避免刷屏
    } finally {
      inflight.delete(session.id)
      const next = pendingUploads.get(session.id)
      if (next) {
        pendingUploads.delete(session.id)
        if (isSameAccount(ctx)) {
          void uploadCloudSession(next)
        }
      }
    }
  })()
  inflight.set(session.id, task)
  await task
}

export const removeCloudSession = async (id: string) => {
  const ctx = captureContext()
  if (!ctx) {
    return
  }
  try {
    await deleteCloudSession(ctx.token, id)
    if (isSameAccount(ctx)) {
      remoteVersions.delete(id)
    }
  } catch {
    // 忽略云端删除失败
  }
}

/** 清空当前账号的云端会话（删除全部对话时调用） */
export const clearCloudSessions = async () => {
  const ctx = captureContext()
  if (!ctx) {
    return
  }
  await deleteAllCloudSessions(ctx.token)
  if (isSameAccount(ctx)) {
    remoteVersions.clear()
    pendingUploads.clear()
  }
}

/** 用本机会话整体替换云端（导入历史后调用）：先清空云端，再上传本机全部会话 */
export const replaceCloudSessions = async () => {
  const ctx = captureContext()
  if (!ctx) {
    return
  }
  await clearCloudSessions()
  await syncCloudSessions(ctx.token, { visible: false })
}

const isSession = (value: unknown): value is Session => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const session = value as Partial<Session>
  return typeof session.id === 'string' && Array.isArray(session.messages)
}

const saveMerged = async (session: Session, localMap: Map<string, SessionSummary>) => {
  const local = localMap.get(session.id)
  if (!local || (session.updatedAt || 0) > (local.updatedAt || 0)) {
    await db.saveSession(session)
    localMap.set(
      session.id,
      toSessionSummary({
        id: session.id,
        title: session.title || '',
        createdAt: session.createdAt || 0,
        updatedAt: session.updatedAt || 0,
      })
    )
    return true
  }
  return false
}

type PullProgress = {
  processed: number
  total: number
  bytesProcessed: number
  bytesTotal: number
  currentTitle: string
}

type PullOptions = {
  signal: AbortSignal
  showProgress: boolean
  stream: boolean
  onProgress?: (progress: PullProgress) => void
}

/** 解析非流式接口错误并抛出统一错误 */
const readHttpError = async (response: Response, path: string) => {
  const data = (await response.json().catch(() => ({}))) as {
    error?: string | { message?: string; code?: string }
    message?: string
  }
  const raw = data.error
  const message =
    typeof raw === 'string'
      ? raw
      : raw && typeof raw === 'object' && typeof raw.message === 'string'
        ? raw.message
        : data.message || `HTTP ${response.status}`
  const code = raw && typeof raw === 'object' && typeof raw.code === 'string' ? raw.code : undefined
  if (response.status === 401) {
    handleUnauthorized(path, 401, message, code)
  }
  throw new HttpError(message, response.status, code)
}

/** 流式拉取全部云端会话（SSE）：按事件实时回报进度，逐条合并到本机 */
const pullByStream = async (
  ctx: AccountContext,
  options: PullOptions
): Promise<{ pulled: number; remote: Map<string, number> }> => {
  const response = await fetch(SYNC_STREAM_URL, {
    headers: { Authorization: `Bearer ${ctx.token}` },
    signal: options.signal,
  })
  if (!response.ok) {
    await readHttpError(response, '/api/cloud/sessions')
  }
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('text/event-stream') || !response.body) {
    // 兼容未提供流式接口的服务端
    return pullByListing(ctx, options)
  }
  const summaries = await db.loadSessionSummaries()
  const localMap = new Map(summaries.map((summary) => [summary.id, summary]))
  const remote = new Map<string, number>()
  let pulled = 0
  let total = 0
  let totalBytes = 0
  let bytesProcessed = 0
  for await (const { event, data } of readServerSentEvents(response.body, options.signal)) {
    assertAccount(ctx, options.signal)
    if (event === 'start') {
      const payload = JSON.parse(data) as { total?: number; totalBytes?: number }
      total = Number(payload.total) || 0
      totalBytes = Number(payload.totalBytes) || 0
      if (options.showProgress) {
        updateCloudSync({ phase: 'downloading', processed: 0, total, bytesProcessed: 0, bytesTotal: totalBytes })
      }
    } else if (event === 'session') {
      const payload = JSON.parse(data) as {
        index: number
        total: number
        size: number
        session: unknown
      }
      total = Number(payload.total) || total
      bytesProcessed += Number(payload.size) || 0
      if (isSession(payload.session)) {
        const session = payload.session
        remote.set(session.id, session.updatedAt || 0)
        if (await saveMerged(session, localMap)) {
          pulled += 1
        }
        if (options.showProgress) {
          updateCloudSync({
            phase: 'downloading',
            processed: Number(payload.index) || 0,
            total,
            bytesProcessed,
            bytesTotal: Math.max(totalBytes, bytesProcessed),
            currentTitle: session.title || '',
          })
        }
        options.onProgress?.({
          processed: Number(payload.index) || 0,
          total,
          bytesProcessed,
          bytesTotal: Math.max(totalBytes, bytesProcessed),
          currentTitle: session.title || '',
        })
      }
    } else if (event === 'error') {
      const payload = JSON.parse(data) as { message?: string; code?: string }
      throw new HttpError(payload.message || '读取云端会话失败', 502, payload.code)
    } else if (event === 'done') {
      break
    }
  }
  return { pulled, remote }
}

/** 兼容接口：一次取回全部会话（旧接口），同样支持进度回调 */
const pullByListing = async (
  ctx: AccountContext,
  options: PullOptions
): Promise<{ pulled: number; remote: Map<string, number> }> => {
  const data = await fetchCloudSessions(ctx.token)
  const list = Array.isArray(data.sessions) ? (data.sessions as unknown[]) : []
  const summaries = await db.loadSessionSummaries()
  const localMap = new Map(summaries.map((summary) => [summary.id, summary]))
  const remote = new Map<string, number>()
  let pulled = 0
  let index = 0
  for (const item of list) {
    assertAccount(ctx, options.signal)
    index += 1
    if (!isSession(item)) {
      continue
    }
    const session = item
    remote.set(session.id, session.updatedAt || 0)
    if (await saveMerged(session, localMap)) {
      pulled += 1
    }
    if (options.showProgress) {
      updateCloudSync({
        phase: 'downloading',
        processed: index,
        total: list.length,
        currentTitle: session.title || '',
      })
    }
    options.onProgress?.({
      processed: index,
      total: list.length,
      bytesProcessed: index,
      bytesTotal: list.length,
      currentTitle: session.title || '',
    })
  }
  return { pulled, remote }
}

/** 定时轮询：只取轻量清单，仅下载云端较新的会话，避免反复下载全部对话 */
const pullByManifest = async (
  ctx: AccountContext,
  options: PullOptions
): Promise<{ pulled: number; remote: Map<string, number> }> => {
  const data = await fetchCloudSessionsManifest(ctx.token, options.signal)
  const list = Array.isArray(data.sessions) ? (data.sessions as { id: string; updatedAt: number; size?: number }[]) : null
  if (!list) {
    return pullByListing(ctx, options)
  }
  const summaries = await db.loadSessionSummaries()
  const localMap = new Map(summaries.map((summary) => [summary.id, summary]))
  const remote = new Map<string, number>()
  for (const item of list) {
    if (item && typeof item.id === 'string') {
      remote.set(item.id, Number(item.updatedAt) || 0)
    }
  }
  const need = list
    .filter((item) => {
      const local = localMap.get(item.id)
      return !local || (Number(item.updatedAt) || 0) > (local.updatedAt || 0)
    })
    .sort((a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0))
  let pulled = 0
  let bytesTotal = 0
  for (const item of list) {
    bytesTotal += Number(item.size) || 0
  }
  if (options.showProgress) {
    updateCloudSync({ phase: 'downloading', processed: 0, total: need.length, bytesTotal })
  }
  let bytesProcessed = 0
  for (let i = 0; i < need.length; i += 1) {
    assertAccount(ctx, options.signal)
    const meta = need[i]
    const responseData = await fetchCloudSession(ctx.token, meta.id, options.signal)
    assertAccount(ctx, options.signal)
    const session = responseData.session
    if (isSession(session)) {
      if (await saveMerged(session, localMap)) {
        pulled += 1
      }
      if (options.showProgress) {
        updateCloudSync({
          phase: 'downloading',
          processed: i + 1,
          total: need.length,
          bytesProcessed,
          bytesTotal: Math.max(bytesTotal, bytesProcessed),
          currentTitle: session.title || '',
        })
      }
      options.onProgress?.({
        processed: i + 1,
        total: need.length,
        bytesProcessed,
        bytesTotal: Math.max(bytesTotal, bytesProcessed),
        currentTitle: session.title || '',
      })
    }
    bytesProcessed += Number(meta.size) || 0
  }
  return { pulled, remote }
}

const pullRemote = async (
  ctx: AccountContext,
  options: PullOptions
): Promise<{ pulled: number; remote: Map<string, number> }> => {
  if (options.stream) {
    return pullByStream(ctx, options)
  }
  return pullByManifest(ctx, options)
}

/**
 * 增量拉取云端会话：流式接口用于首次/手动同步（实时进度），
 * 定时轮询走清单接口只下载变化项。返回合并到本机的数量。
 */
export const pullCloudSessions = async (
  token: string,
  options: { visible?: boolean; signal?: AbortSignal; stream?: boolean } = {}
) => {
  const ctx = captureContext(token)
  if (!ctx) {
    return { pulled: 0 }
  }
  if (batchTask && batchContext && batchContext.token === ctx.token && batchContext.userId === ctx.userId) {
    // 已有批量同步在跑，避免重复请求；等它结束后再补一次拉取
    await batchTask.catch(() => undefined)
  }
  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort()
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }
  const signal = controller.signal
  if (options.visible) {
    beginCloudSync('downloading', true)
  }
  try {
    const result = await pullRemote(ctx, {
      signal,
      showProgress: Boolean(options.visible),
      stream: Boolean(options.stream),
    })
    for (const [id, updatedAt] of result.remote) {
      remoteVersions.set(id, updatedAt)
    }
    // 后台轮询同时补齐上次因断网未上传成功的本机会话，保证最终一致
    if (!options.visible && !options.stream) {
      const summaries = await db.loadSessionSummaries()
      const pending = summaries.filter((summary) => {
        const remoteUpdated = result.remote.get(summary.id)
        return remoteUpdated === undefined || (summary.updatedAt || 0) > remoteUpdated
      })
      for (const summary of pending) {
        assertAccount(ctx, signal)
        const session = await db.loadSession(summary.id)
        if (!session) {
          continue
        }
        assertAccount(ctx, signal)
        await saveCloudSession(ctx.token, session.id, session)
        result.remote.set(session.id, session.updatedAt || 0)
        remoteVersions.set(session.id, session.updatedAt || 0)
      }
    }
    if (options.visible) {
      finishCloudSync()
    }
    return { pulled: result.pulled }
  } catch (error) {
    if (isAbortError(error)) {
      return { pulled: 0 }
    }
    const info = toSyncError(error)
    if (options.visible || info.quota) {
      finishCloudSync(info)
    }
    throw error
  } finally {
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}

/**
 * 账号登录后的全量增量同步：
 * 1. 流式下载云端较新会话（字节/对话数进度）；
 * 2. 只上传本机比云端新或不存在的会话（对话数进度）。
 */
export const syncCloudSessions = async (
  token: string,
  options: { visible?: boolean } = {}
): Promise<SyncResult> => {
  const ctx = captureContext(token)
  if (!ctx) {
    return EMPTY_RESULT
  }
  if (batchTask && batchContext && batchContext.token === ctx.token && batchContext.userId === ctx.userId) {
    return batchTask
  }
  const controller = new AbortController()
  batchController = controller
  batchContext = ctx
  const visible = options.visible !== false
  if (visible) {
    beginCloudSync('downloading', true)
  }
  const run = async (): Promise<SyncResult> => {
    try {
      assertAccount(ctx, controller.signal)
      const pulledResult = await pullByStream(ctx, {
        signal: controller.signal,
        showProgress: visible,
        stream: true,
      })
      for (const [id, updatedAt] of pulledResult.remote) {
        remoteVersions.set(id, updatedAt)
      }
      const summaries = await db.loadSessionSummaries()
      const candidates = summaries.filter((summary) => {
        const remoteUpdated = pulledResult.remote.get(summary.id)
        return remoteUpdated === undefined || (summary.updatedAt || 0) > remoteUpdated
      })
      let uploaded = 0
      if (candidates.length > 0) {
        if (visible) {
          updateCloudSync({ phase: 'uploading', processed: 0, total: candidates.length, bytesProcessed: 0, bytesTotal: 0 })
        }
        for (let i = 0; i < candidates.length; i += 1) {
          assertAccount(ctx, controller.signal)
          const summary = candidates[i]
          const session = await db.loadSession(summary.id)
          if (!session) {
            continue
          }
          await saveCloudSession(ctx.token, session.id, session)
          pulledResult.remote.set(session.id, session.updatedAt || 0)
          remoteVersions.set(session.id, session.updatedAt || 0)
          uploaded += 1
          if (visible) {
            updateCloudSync({
              phase: 'uploading',
              processed: i + 1,
              total: candidates.length,
              currentTitle: session.title || '',
            })
          }
        }
      }
      if (visible) {
        finishCloudSync()
      }
      return {
        pulled: pulledResult.pulled,
        uploaded,
        remoteTotal: pulledResult.remote.size,
        skipped: summaries.length - uploaded,
      }
    } catch (error) {
      if (isAbortError(error)) {
        return EMPTY_RESULT
      }
      const info = toSyncError(error)
      if (visible || info.quota) {
        finishCloudSync(info)
      }
      throw error
    } finally {
      if (batchController === controller) {
        batchController = null
        batchTask = null
        batchContext = null
      }
    }
  }
  const task = run()
  batchTask = task
  return task
}
