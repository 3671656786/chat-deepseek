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

/** 云端账号信息 */
export type AccountUser = { id: string; username: string }

/** 本机设置，存 localStorage：API Key、模型接入、账号、语言、主题、位置、朗读音色、开关等 */
type Settings = {
  apiKey: string | null
  provider: ProviderConfig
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

const DEFAULT_PROVIDER: ProviderConfig = {
  template: 'deepseek',
  protocol: 'anthropic',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
}

const KEYS = {
  apiKey: 'chat-demo:api-key',
  provider: 'chat-demo:provider',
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

export const useSettings = create<Settings>(() => ({
  apiKey: read(KEYS.apiKey),
  provider: { ...DEFAULT_PROVIDER, ...readJson<Partial<ProviderConfig>>(KEYS.provider, {}) },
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
}))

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
