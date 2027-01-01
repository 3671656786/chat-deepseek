import { create } from 'zustand'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** 模型接入配置：预设模板或自定义 API */
export type ProviderConfig = {
  template: string
  protocol: 'anthropic' | 'openai'
  baseUrl: string
  model: string
}

/** 推理等级（仿官方 Low / High / Max） */
export type ReasoningEffort = 'low' | 'high' | 'max'

/** 模型提供商配置：一个提供商可包含多个模型 */
export type ModelProvider = {
  id: string
  name: string
  template: string
  protocol: 'anthropic' | 'openai'
  baseUrl: string
  apiKey: string
  models: string[]
  builtin?: boolean
}

/** 云端账号信息 */
export type AccountUser = { id: string; username: string }

/** 账号云端配置：API Key、模型与对话偏好，加密保存在服务器，按账号隔离 */
export type CloudConfigPayload = {
  apiKey?: string
  providers?: ModelProvider[]
  activeProviderId?: string
  activeModel?: string
  reasoningEffort?: ReasoningEffort
  thinking?: boolean
  search?: boolean
  safetyCheck?: boolean
}

/**
 * 应用设置：
 * - 设备偏好（语言、主题、位置、朗读音色、侧边栏）保存在本机 localStorage；
 * - 模型接入、API Key、推理等「账号配置」只保存在内存与服务器加密云端，不落本机，
 *   避免同一浏览器切换账号时泄露上一个账号的密钥与配置。
 */
type Settings = {
  apiKey: string | null
  provider: ProviderConfig
  providers: ModelProvider[]
  activeProviderId: string
  activeModel: string
  reasoningEffort: ReasoningEffort
  accountToken: string | null
  accountUser: AccountUser | null
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  thinking: boolean
  search: boolean
  safetyCheck: boolean
  siderCollapsed: boolean
}

/** DeepSeek 官方 API 当前有效的模型 ID（api-docs.deepseek.com/quick_start/pricing） */
export const DEEPSEEK_MODELS = ['deepseek-flash', 'deepseek-v4-pro']

const DEFAULT_PROVIDER: ProviderConfig = {
  template: 'deepseek',
  protocol: 'anthropic',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
}

const KEYS = {
  accountToken: 'chat-demo:account-token',
  accountUser: 'chat-demo:account-user',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  siderCollapsed: 'chat-demo:sider-collapsed-v2',
} as const

/** 旧版本写在本机的敏感/账号级配置，启动时彻底清除，避免跨账号残留 */
const LEGACY_ACCOUNT_KEYS = [
  'chat-demo:api-key',
  'chat-demo:provider',
  'chat-demo:providers',
  'chat-demo:active-provider',
  'chat-demo:active-model',
  'chat-demo:reasoning-effort',
  'chat-demo:thinking',
  'chat-demo:search',
  'chat-demo:safety-check',
  'chat-demo:cloud-sync',
  'chat-demo:cloud-auto-dismissed',
]

const purgeLegacyAccountStorage = () => {
  try {
    for (const key of LEGACY_ACCOUNT_KEYS) {
      localStorage.removeItem(key)
    }
    const remove: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (key && key.startsWith('chat-demo:cloud-auto-dismissed:')) {
        remove.push(key)
      }
    }
    remove.forEach((key) => localStorage.removeItem(key))
  } catch {
    // 存储不可用时忽略
  }
}
purgeLegacyAccountStorage()

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

const readJson = <T>(key: string, fallback: T): T => {
  try {
    const raw = read(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

/** 新账号的默认提供商列表：DeepSeek 为内置，密钥为空，登录后从云端配置恢复 */
const defaultProviders = (): ModelProvider[] => [
  {
    id: 'deepseek',
    name: 'DeepSeek API',
    template: DEFAULT_PROVIDER.template,
    protocol: DEFAULT_PROVIDER.protocol,
    baseUrl: DEFAULT_PROVIDER.baseUrl,
    apiKey: '',
    models: [...DEEPSEEK_MODELS],
    builtin: true,
  },
]

const providerOf = (provider: ModelProvider): ProviderConfig => ({
  template: provider.template,
  protocol: provider.protocol,
  baseUrl: provider.baseUrl,
  model: provider.models[0] || DEFAULT_PROVIDER.model,
})

export const useSettings = create<Settings>(() => ({
  apiKey: null,
  provider: { ...DEFAULT_PROVIDER },
  providers: defaultProviders(),
  activeProviderId: 'deepseek',
  activeModel: 'deepseek-flash',
  reasoningEffort: 'high',
  accountToken: read(KEYS.accountToken),
  accountUser: readJson<AccountUser | null>(KEYS.accountUser, null),
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  thinking: false,
  search: false,
  safetyCheck: true,
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
}))

export const getActiveProvider = (
  providers: ModelProvider[] = useSettings.getState().providers,
  activeProviderId: string = useSettings.getState().activeProviderId
): ModelProvider =>
  providers.find((provider) => provider.id === activeProviderId) || providers[0]

/** 同步旧字段，保证未迁移的调用方与当前选中提供商一致 */
const syncActiveProvider = (providers: ModelProvider[], activeProviderId: string, activeModel: string) => {
  const current = getActiveProvider(providers, activeProviderId)
  const nextProvider: ProviderConfig = { ...providerOf(current), model: activeModel || current.models[0] || DEFAULT_PROVIDER.model }
  useSettings.setState({
    providers,
    activeProviderId,
    activeModel: nextProvider.model,
    provider: nextProvider,
    apiKey: current.apiKey || null,
  })
}

export const setProviders = (providers: ModelProvider[], activeProviderId?: string, activeModel?: string) => {
  const list = providers.length > 0 ? providers : defaultProviders()
  const id = activeProviderId || useSettings.getState().activeProviderId
  const cur = getActiveProvider(list, id)
  const model = activeModel || (cur.id === useSettings.getState().activeProviderId
    ? useSettings.getState().activeModel
    : cur.models[0] || DEFAULT_PROVIDER.model)
  syncActiveProvider(list, cur.id, model)
}

export const setActiveModel = (providerId: string, model: string) => {
  const { providers } = useSettings.getState()
  syncActiveProvider(providers, providerId, model)
}

export const setReasoningEffort = (reasoningEffort: ReasoningEffort) => {
  useSettings.setState({ reasoningEffort })
  if (reasoningEffort !== 'low' && !useSettings.getState().thinking) {
    setThinking(true)
  }
}

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

/** 修改当前提供商的 API Key（仅保存在内存，随后自动加密保存到云端） */
export const setApiKey = (apiKey: string | null) => {
  const { providers, activeProviderId } = useSettings.getState()
  const current = getActiveProvider(providers, activeProviderId)
  const next = providers.map((provider) =>
    provider.id === current.id ? { ...provider, apiKey: apiKey || '' } : provider
  )
  syncActiveProvider(next, current.id, useSettings.getState().activeModel)
}

export const setProvider = (provider: ProviderConfig) => {
  useSettings.setState({ provider })
}

export const setAccount = (token: string | null, user: AccountUser | null) => {
  write(KEYS.accountToken, token)
  write(KEYS.accountUser, user ? JSON.stringify(user) : null)
  useSettings.setState({
    accountToken: token,
    accountUser: user,
  })
}

export const setThinking = (thinking: boolean) => {
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  useSettings.setState({ search })
}

export const setSafetyCheck = (safetyCheck: boolean) => {
  useSettings.setState({ safetyCheck })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}

/** 从云端配置恢复账号设置（登录 / 切换账号时调用） */
export const applyCloudConfig = (remote: CloudConfigPayload | null) => {
  const savedProviders = Array.isArray(remote?.providers) ? remote.providers : []
  const providers = savedProviders.length > 0
    ? savedProviders.map((provider) => ({
        ...provider,
        apiKey: provider.apiKey || '',
        models: provider.models?.length ? provider.models : [...DEEPSEEK_MODELS],
      }))
    : defaultProviders()
  const activeProviderId = providers.some((p) => p.id === remote?.activeProviderId)
    ? String(remote?.activeProviderId)
    : providers[0].id
  const current = getActiveProvider(providers, activeProviderId)
  // 兼容旧版只保存顶层 apiKey 的数据
  if (!current.apiKey && remote?.apiKey && current.id === 'deepseek') {
    providers.forEach((p) => {
      if (p.id === current.id) {
        p.apiKey = String(remote.apiKey)
      }
    })
  }
  const activeModel = remote?.activeModel && current.models.includes(remote.activeModel)
    ? remote.activeModel
    : current.models[0] || DEFAULT_PROVIDER.model
  const reasoningEffort: ReasoningEffort =
    remote?.reasoningEffort === 'low' || remote?.reasoningEffort === 'max'
      ? remote.reasoningEffort
      : 'high'
  useSettings.setState({
    providers,
    activeProviderId,
    activeModel,
    provider: { ...providerOf(current), model: activeModel },
    apiKey: current.apiKey || null,
    reasoningEffort,
    thinking: typeof remote?.thinking === 'boolean' ? remote.thinking : false,
    search: typeof remote?.search === 'boolean' ? remote.search : false,
    safetyCheck: typeof remote?.safetyCheck === 'boolean' ? remote.safetyCheck : true,
  })
}

/** 退出登录 / 切换账号时清空账号级设置，防止上一个账号的密钥与模型配置残留 */
export const resetCloudSettings = () => {
  const providers = defaultProviders()
  const current = providers[0]
  useSettings.setState({
    apiKey: null,
    providers,
    activeProviderId: current.id,
    activeModel: current.models[0],
    provider: { ...providerOf(current), model: current.models[0] },
    reasoningEffort: 'high',
    thinking: false,
    search: false,
    safetyCheck: true,
  })
}

/** 收集当前需要同步到云端的账号配置 */
export const collectCloudConfig = (): CloudConfigPayload => {
  const state = useSettings.getState()
  const current = getActiveProvider(state.providers, state.activeProviderId)
  return {
    apiKey: current.apiKey || state.apiKey || '',
    providers: state.providers,
    activeProviderId: state.activeProviderId,
    activeModel: state.activeModel,
    reasoningEffort: state.reasoningEffort,
    thinking: state.thinking,
    search: state.search,
    safetyCheck: state.safetyCheck,
  }
}
