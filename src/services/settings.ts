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

/** 本机设置，存 localStorage：API Key、模型接入、账号、语言、主题、位置、朗读音色、开关等 */
type Settings = {
  apiKey: string | null
  provider: ProviderConfig
  providers: ModelProvider[]
  activeProviderId: string
  activeModel: string
  reasoningEffort: ReasoningEffort
  accountToken: string | null
  accountUser: AccountUser | null
  cloudSync: boolean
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
  apiKey: 'chat-demo:api-key',
  provider: 'chat-demo:provider',
  providers: 'chat-demo:providers',
  activeProviderId: 'chat-demo:active-provider',
  activeModel: 'chat-demo:active-model',
  reasoningEffort: 'chat-demo:reasoning-effort',
  accountToken: 'chat-demo:account-token',
  accountUser: 'chat-demo:account-user',
  cloudSync: 'chat-demo:cloud-sync',
  locale: 'chat-demo:locale',
  location: 'chat-demo:location',
  themePreference: 'chat-demo:theme-preference',
  ttsVoice: 'chat-demo:tts-voice',
  thinking: 'chat-demo:thinking',
  search: 'chat-demo:search',
  safetyCheck: 'chat-demo:safety-check',
  siderCollapsed: 'chat-demo:sider-collapsed',
} as const

const readJson = <T>(key: string, fallback: T): T => {
  try {
    const raw = read(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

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

/** 兼容旧配置：首次使用从 provider + apiKey 迁移到多提供商模型库 */
const initialProviders = (): ModelProvider[] => {
  const saved = readJson<ModelProvider[] | null>(KEYS.providers, null)
  if (Array.isArray(saved) && saved.length > 0) {
    // 清理历史版本写入的展示名与已下线模型名，仅保留官方有效 ID
    return saved.map((p) => {
      if (p.id !== 'deepseek') {
        return p
      }
      const valid = (p.models || []).filter((m) => DEEPSEEK_MODELS.includes(m))
      return { ...p, models: valid.length > 0 ? valid : [...DEEPSEEK_MODELS] }
    })
  }
  const provider = { ...DEFAULT_PROVIDER, ...readJson<Partial<ProviderConfig>>(KEYS.provider, {}) }
  const models = [...DEEPSEEK_MODELS]
  return [{
    id: 'deepseek',
    name: 'DeepSeek API',
    template: provider.template,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    apiKey: read(KEYS.apiKey) || '',
    models,
    builtin: true,
  }]
}

const activeProvider = (providers: ModelProvider[], id: string | null) =>
  providers.find((p) => p.id === id) || providers[0]

export const useSettings = create<Settings>(() => {
  const provider = { ...DEFAULT_PROVIDER, ...readJson<Partial<ProviderConfig>>(KEYS.provider, {}) }
  const providers = initialProviders()
  const current = activeProvider(providers, read(KEYS.activeProviderId))
  let activeModel = read(KEYS.activeModel)
  if (!activeModel || !current.models.includes(activeModel)) {
    activeModel = current.models[0] || provider.model
    write(KEYS.activeModel, activeModel)
  }
  const savedEffort = read(KEYS.reasoningEffort)
  const reasoningEffort: ReasoningEffort =
    savedEffort === 'low' || savedEffort === 'max' ? savedEffort : 'high'
  return {
  apiKey: read(KEYS.apiKey),
  provider,
  providers,
  activeProviderId: current.id,
  activeModel: activeModel || current.models[0] || provider.model,
  reasoningEffort,
  accountToken: read(KEYS.accountToken),
  accountUser: readJson<AccountUser | null>(KEYS.accountUser, null),
  cloudSync: read(KEYS.cloudSync) === 'true',
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  thinking: read(KEYS.thinking) === 'true',
  search: read(KEYS.search) === 'true',
  safetyCheck: read(KEYS.safetyCheck) !== 'false',
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
  }
})

/** 同步旧字段，保证未迁移的调用方（API Key 校验等）与当前选中提供商一致 */
const syncActiveProvider = (providers: ModelProvider[], activeProviderId: string, activeModel: string) => {
  const current = activeProvider(providers, activeProviderId)
  const nextProvider: ProviderConfig = {
    template: current.template,
    protocol: current.protocol,
    baseUrl: current.baseUrl,
    model: activeModel || current.models[0] || DEFAULT_PROVIDER.model,
  }
  write(KEYS.provider, JSON.stringify(nextProvider))
  useSettings.setState({ providers, activeProviderId, activeModel: nextProvider.model, provider: nextProvider, apiKey: current.apiKey || null })
  write(KEYS.apiKey, current.apiKey || null)
}

export const setProviders = (providers: ModelProvider[], activeProviderId?: string, activeModel?: string) => {
  write(KEYS.providers, JSON.stringify(providers))
  const id = activeProviderId || useSettings.getState().activeProviderId
  const cur = activeProvider(providers, id)
  const model = activeModel || (cur.id === useSettings.getState().activeProviderId
    ? useSettings.getState().activeModel
    : cur.models[0] || DEFAULT_PROVIDER.model)
  write(KEYS.activeProviderId, cur.id)
  write(KEYS.activeModel, model)
  syncActiveProvider(providers, cur.id, model)
}

export const setActiveModel = (providerId: string, model: string) => {
  write(KEYS.activeProviderId, providerId)
  write(KEYS.activeModel, model)
  const { providers } = useSettings.getState()
  syncActiveProvider(providers, providerId, model)
}

export const setReasoningEffort = (reasoningEffort: ReasoningEffort) => {
  write(KEYS.reasoningEffort, reasoningEffort)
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

export const setApiKey = (apiKey: string | null) => {
  write(KEYS.apiKey, apiKey)
  const { providers, activeProviderId } = useSettings.getState()
  const current = activeProvider(providers, activeProviderId)
  if (current.id === 'deepseek' || !current.apiKey) {
    const next = providers.map((p) => (p.id === current.id ? { ...p, apiKey: apiKey || '' } : p))
    write(KEYS.providers, JSON.stringify(next))
    useSettings.setState({ apiKey, providers: next })
    return
  }
  useSettings.setState({ apiKey })
}

export const setProvider = (provider: ProviderConfig) => {
  write(KEYS.provider, JSON.stringify(provider))
  useSettings.setState({ provider })
}

export const setAccount = (token: string | null, user: AccountUser | null) => {
  write(KEYS.accountToken, token)
  write(KEYS.accountUser, user ? JSON.stringify(user) : null)
  if (!user) {
    write(KEYS.cloudSync, null)
  }
  useSettings.setState({
    accountToken: token,
    accountUser: user,
    cloudSync: user ? useSettings.getState().cloudSync : false,
  })
}

export const setCloudSync = (cloudSync: boolean) => {
  if (!useSettings.getState().accountToken) {
    return
  }
  write(KEYS.cloudSync, String(cloudSync))
  useSettings.setState({ cloudSync })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSafetyCheck = (safetyCheck: boolean) => {
  write(KEYS.safetyCheck, String(safetyCheck))
  useSettings.setState({ safetyCheck })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}
