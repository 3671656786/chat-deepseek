import { create } from 'zustand'
import {
  AUTH_EXPIRED_EVENT,
  AuthExpiredError,
  fetchCloudConfig,
  fetchMe,
  loginAccount,
  registerAccount,
  saveCloudConfig,
} from './account.js'
import {
  applyCloudConfig,
  collectCloudConfig,
  resetCloudSettings,
  setAccount,
  useSettings,
  type AccountUser,
} from './settings.js'
import * as db from './chat/db.js'
import { initChat, resetChatStore } from './chat/store.js'
import { applyPulledSessions } from './chat/cloudSyncScheduler.js'
import { resetCloudSync, syncCloudSessions } from './chat/cloudSync.js'
import { resetCloudSyncState } from './chat/cloudSyncState.js'
import { stopReadAloud } from './speech/readAloud.js'
import { closeSettings } from '../components/settings/settingsDialogState.js'
import { closeMobileSider } from '../components/sider/mobileSiderState.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { useConversationSearch } from '../components/search/conversationSearchState.js'

export type AccountPhase = 'checking' | 'guest' | 'activating' | 'ready' | 'error'

export const useAccountSession = create<{
  phase: AccountPhase
  error: string | null
}>(() => {
  const { accountToken, accountUser } = useSettings.getState()
  return {
    phase: accountToken && accountUser ? 'checking' : 'guest',
    error: null,
  }
})

const setSession = (phase: AccountPhase, error: string | null = null) =>
  useAccountSession.setState({ phase, error })

let activeUserId: string | null = null
let generation = 0
let bootstrapped = false
let configUnsub: (() => void) | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null
let lastSavedConfig = ''

const stopAutoSave = () => {
  configUnsub?.()
  configUnsub = null
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
}

/** 把当前账号配置（API Key / 模型 / 对话偏好）加密保存到云端，返回是否成功 */
export const persistCloudConfig = async (force = false): Promise<boolean> => {
  const state = useSettings.getState()
  const token = state.accountToken
  if (!token || !activeUserId) {
    return false
  }
  const payload = collectCloudConfig()
  const serialized = JSON.stringify(payload)
  if (!force && serialized === lastSavedConfig) {
    return true
  }
  const gen = generation
  try {
    await saveCloudConfig(token, payload)
    if (gen === generation) {
      lastSavedConfig = serialized
    }
    return true
  } catch (error) {
    if (error instanceof AuthExpiredError) {
      return false
    }
    // 保存失败不打断界面，交由调用方提示或在下一次修改时重试
    return false
  }
}

/** 立即落盘当前待保存的配置（API Key 校验 / 模型提供商保存后调用），返回是否成功 */
export const flushCloudConfigSave = async (): Promise<boolean> => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  return persistCloudConfig(true)
}

const startAutoSave = () => {
  stopAutoSave()
  lastSavedConfig = JSON.stringify(collectCloudConfig())
  configUnsub = useSettings.subscribe((state, previous) => {
    if (
      state.providers === previous.providers &&
      state.activeProviderId === previous.activeProviderId &&
      state.activeModel === previous.activeModel &&
      state.reasoningEffort === previous.reasoningEffort &&
      state.thinking === previous.thinking &&
      state.search === previous.search &&
      state.safetyCheck === previous.safetyCheck &&
      state.apiKey === previous.apiKey
    ) {
      return
    }
    if (!state.accountToken || !activeUserId) {
      return
    }
    if (JSON.stringify(collectCloudConfig()) === lastSavedConfig) {
      return
    }
    if (saveTimer) {
      clearTimeout(saveTimer)
    }
    saveTimer = setTimeout(() => {
      saveTimer = null
      void persistCloudConfig()
    }, 600)
  })
}

/** 清空当前账号在本机的全部数据与内存状态（不修改登录 token） */
const resetAccountScopedState = async (clearDb: boolean) => {
  const previousUser = activeUserId
  generation += 1
  stopAutoSave()
  resetCloudSync()
  stopReadAloud()
  closeSettings()
  closeMobileSider()
  closeSearchPanel()
  useConversationSearch.getState().closeSearch()
  resetChatStore()
  resetCloudSyncState()
  if (clearDb && previousUser) {
    await db.clearUserData(previousUser).catch(() => {
      // 清理失败不阻塞退出流程
    })
  }
  db.setDbUser(null)
  activeUserId = null
  lastSavedConfig = ''
  resetCloudSettings()
}

const teardown = async (options: { clearDb: boolean }) => {
  await resetAccountScopedState(options.clearDb)
}

/** 登录成功后激活账号：加载云端配置与本机会话，并启动首次增量同步 */
const activate = async (token: string, user: AccountUser) => {
  if (activeUserId) {
    // 直接切换账号（未走退出流程）时先清空上一个账号的全部本机数据
    await teardown({ clearDb: true })
  }
  const gen = ++generation
  setSession('activating')
  setAccount(token, user)
  activeUserId = user.id
  db.setDbUser(user.id)
  resetChatStore()
  resetCloudSync()
  resetCloudSyncState()

  let remote = null
  try {
    remote = await fetchCloudConfig(token)
  } catch (error) {
    if (error instanceof AuthExpiredError) {
      await teardown({ clearDb: true })
      setSession('guest')
      throw error
    }
    if (gen !== generation) {
      return
    }
    setSession('error', error instanceof Error ? error.message : String(error))
    throw error
  }
  if (gen !== generation) {
    return
  }
  applyCloudConfig(remote)
  startAutoSave()
  try {
    await initChat()
  } catch {
    // initChat 内部已记录 initError，界面可重试
  }
  if (gen !== generation) {
    return
  }
  setSession('ready')

  void (async () => {
    try {
      const result = await syncCloudSessions(token, { visible: true })
      if (gen !== generation) {
        return
      }
      await applyPulledSessions(result.pulled)
    } catch {
      // 同步错误已显示在进度面板
    }
  })()
}

export const loginWithPassword = async (username: string, password: string) => {
  const result = await loginAccount(username, password)
  await activate(result.token, result.user)
  return result.user
}

export const registerWithPassword = async (username: string, password: string) => {
  const result = await registerAccount(username, password)
  await activate(result.token, result.user)
  return result.user
}

/** 设备授权 / 第三方登录完成后激活账号 */
export const completeLogin = async (token: string, user: AccountUser) => {
  await activate(token, user)
  return user
}

/** 启动时校验本地 token 并恢复账号会话 */
export const bootstrapAccount = async (force = false) => {
  if (bootstrapped && !force) {
    return
  }
  bootstrapped = true
  void db.deleteLegacyDatabase()
  const { accountToken, accountUser } = useSettings.getState()
  if (!accountToken || !accountUser) {
    if (accountToken || accountUser) {
      setAccount(null, null)
    }
    resetAccountScopedState(false)
    setSession('guest')
    return
  }
  setSession('checking')
  const gen = generation
  try {
    const user = await fetchMe(accountToken)
    if (gen !== generation) {
      return
    }
    if (!user) {
      setAccount(null, null)
      setSession('guest')
      return
    }
    await activate(accountToken, user)
  } catch (error) {
    if (error instanceof AuthExpiredError) {
      setSession('guest')
      return
    }
    if (gen === generation) {
      setSession('error', error instanceof Error ? error.message : String(error))
    }
  }
}

/** 退出登录：先保存配置，再清空该账号全部本机会话、附件与密钥配置 */
export const logoutAccount = async () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
    await persistCloudConfig(false).catch(() => undefined)
  }
  await teardown({ clearDb: true })
  setAccount(null, null)
  setSession('guest')
}

if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_EXPIRED_EVENT, () => {
    void (async () => {
      await teardown({ clearDb: true })
      setAccount(null, null)
      setSession('guest')
    })()
  })
}
