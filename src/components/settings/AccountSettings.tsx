import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  fetchAuthConfig,
  fetchCloudConfig,
  fetchCloudSessions,
  saveCloudConfig,
  deleteCloudConfig,
  fetchCloudUsage,
  loginAccount,
  logoutAccount,
  pollDeviceAuth,
  registerAccount,
  setAccount as commitAccount,
  startDeviceAuth,
  type AuthConfig,
  type CloudConfig,
  type CloudUsage,
  type DeviceStart,
} from '../../services/account.js'
import {
  setApiKey, setCloudSync, setProviders, setReasoningEffort,
  setSafetyCheck, setSearch, setThinking, useSettings,
} from '../../services/settings.js'
import { syncCloudSessions } from '../../services/chat/cloudSync.js'
import { pullAndApplyCloudSessions } from '../../services/chat/cloudSyncScheduler.js'
import { useChatStore } from '../../services/chat/store.js'
import { dismissAutoSync, isAutoSyncDismissed, setCloudSyncing, useCloudSyncState } from '../../services/chat/cloudSyncState.js'
import { ShareManage } from './ShareManage.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

export const AccountSettings = () => {
  const t = useTranslate()
  const user = useSettings((state) => state.accountUser)
  const token = useSettings((state) => state.accountToken)
  const cloudSync = useSettings((state) => state.cloudSync)
  const [config, setConfig] = useState<AuthConfig | null>(null)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [syncingCloud, setSyncingCloud] = useState(false)
  const [error, setError] = useState('')
  const [device, setDevice] = useState<DeviceStart | null>(null)
  const [deviceError, setDeviceError] = useState('')
  const [usage, setUsage] = useState<CloudUsage | null>(null)
  const autoSyncTokenRef = useRef<string | null>(null)
  const [cloudConfigSaved, setCloudConfigSaved] = useState(false)
  const [savingConfig, setSavingConfig] = useState(false)
  const syncing = useCloudSyncState((state) => state.syncing)

  useEffect(() => {
    void fetchAuthConfig().then(setConfig).catch(() => setConfig(null))
  }, [])

  const refreshUsage = useCallback(async (auth?: string | null) => {
    const current = auth ?? useSettings.getState().accountToken
    if (!current) {
      setUsage(null)
      return
    }
    try {
      setUsage(await fetchCloudUsage(current))
    } catch {
      // 忽略容量查询失败
    }
  }, [])

  useEffect(() => {
    if (token && config?.parseflowEnabled === true) {
      void refreshUsage(token)
    } else {
      setUsage(null)
    }
  }, [token, config?.parseflowEnabled, refreshUsage])

  const collectCloudConfig = (): CloudConfig => {
    const state = useSettings.getState()
    return {
      apiKey: state.apiKey || '',
      providers: state.providers,
      activeProviderId: state.activeProviderId,
      activeModel: state.activeModel,
      reasoningEffort: state.reasoningEffort,
      thinking: state.thinking,
      search: state.search,
      safetyCheck: state.safetyCheck,
    }
  }

  const applyCloudConfig = (remote: CloudConfig, force = false) => {
    const state = useSettings.getState()
    if (remote.providers?.length && (force || state.providers.length <= 1)) {
      setProviders(remote.providers, remote.activeProviderId, remote.activeModel)
    }
    if (remote.apiKey && (force || !state.apiKey)) {
      setApiKey(remote.apiKey)
    }
    if (remote.reasoningEffort && (force || !localStorage.getItem('chat-demo:reasoning-effort'))) {
      setReasoningEffort(remote.reasoningEffort)
    }
    if (typeof remote.thinking === 'boolean' && force) {
      setThinking(remote.thinking)
    }
    if (typeof remote.search === 'boolean' && force) {
      setSearch(remote.search)
    }
    if (typeof remote.safetyCheck === 'boolean' && force) {
      setSafetyCheck(remote.safetyCheck)
    }
  }

  const handleSaveCloudConfig = async () => {
    if (!token) {
      return
    }
    setSavingConfig(true)
    try {
      await saveCloudConfig(token, collectCloudConfig())
      setCloudConfigSaved(true)
      showToast({ key: 'cloudConfigSaved' })
    } catch (err) {
      showToast({
        key: 'cloudSyncFailed',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    } finally {
      setSavingConfig(false)
    }
  }

  const handleRestoreCloudConfig = async () => {
    if (!token) {
      return
    }
    setSavingConfig(true)
    try {
      const remote = await fetchCloudConfig(token)
      if (!remote) {
        showToast({ key: 'cloudConfigNotFound' })
      } else {
        applyCloudConfig(remote, true)
        showToast({ key: 'cloudConfigRestored' })
      }
    } catch (err) {
      showToast({
        key: 'cloudSyncFailed',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    } finally {
      setSavingConfig(false)
    }
  }

  const handleDeleteCloudConfig = async () => {
    if (!token) {
      return
    }
    setSavingConfig(true)
    try {
      await deleteCloudConfig(token)
      setCloudConfigSaved(false)
      showToast({ key: 'cloudConfigRemoved' })
    } catch (err) {
      showToast({
        key: 'cloudSyncFailed',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    } finally {
      setSavingConfig(false)
    }
  }

  // 新设备登录：云端有数据时自动开启同步并导入配置与会话；用户手动关闭过则不自动开启
  useEffect(() => {
    if (!token || config?.parseflowEnabled !== true || autoSyncTokenRef.current === token) {
      return
    }
    autoSyncTokenRef.current = token
    if (isAutoSyncDismissed(user?.id)) {
      return
    }
    void (async () => {
      try {
        const [remoteConfig, remoteSessions] = await Promise.all([
          fetchCloudConfig(token),
          fetchCloudSessions(token),
        ])
        const hasData = Boolean(remoteConfig) ||
          (Array.isArray(remoteSessions.sessions) && remoteSessions.sessions.length > 0)
        if (!hasData) {
          return
        }
        setCloudSyncing(true)
        if (remoteConfig) {
          applyCloudConfig(remoteConfig)
          setCloudConfigSaved(true)
        }
        setCloudSync(true)
        await syncCloudSessions(token, useChatStore.getState().sessions)
        await pullAndApplyCloudSessions(token)
        await refreshUsage(token)
      } catch {
        setCloudSync(false)
      } finally {
        setCloudSyncing(false)
      }
    })()
  }, [token, user?.id, config?.parseflowEnabled, refreshUsage])

  useEffect(() => {
    if (!device) {
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    let delay = (device.interval || 3) * 1000
    const poll = async () => {
      try {
        const result = await pollDeviceAuth(device.deviceCode)
        if (cancelled) {
          return
        }
        if (result.status === 'authorized' && result.token && result.user) {
          commitAccount(result.token, result.user)
          setDevice(null)
          setError('')
          return
        }
        if (result.status === 'pending' || result.status === 'slow_down') {
          delay = (result.interval || device.interval || 3) * 1000
        } else {
          setDeviceError(t('accountDeviceFailed', { message: result.message || result.status }))
          setDevice(null)
          return
        }
      } catch (err) {
        if (!cancelled) {
          setDeviceError(t('accountDeviceFailed', {
            message: err instanceof Error ? err.message : String(err),
          }))
          setDevice(null)
          return
        }
      }
      if (!cancelled) {
        timer = setTimeout(() => void poll(), delay)
      }
    }
    timer = setTimeout(() => void poll(), delay)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [device, t])

  const submit = async () => {
    if (!username.trim() || !password || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      if (mode === 'register') {
        await registerAccount(username.trim(), password)
      } else {
        await loginAccount(username.trim(), password)
      }
      setPassword('')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(t(mode === 'register' ? 'accountRegisterFailed' : 'accountLoginFailed', { message }))
    } finally {
      setBusy(false)
    }
  }

  const startDevice = async () => {
    setBusy(true)
    setDeviceError('')
    try {
      setDevice(await startDeviceAuth())
    } catch (err) {
      setDeviceError(t('accountDeviceFailed', {
        message: err instanceof Error ? err.message : String(err),
      }))
    } finally {
      setBusy(false)
    }
  }

  const toggleCloudSync = async () => {
    if (!token) {
      return
    }
    if (!isPf) {
      showToast({ key: 'cloudSyncNotReady' })
      return
    }
    setSyncingCloud(true)
    try {
      await syncCloudSessions(token, useChatStore.getState().sessions)
      setCloudSync(true)
      await refreshUsage(token)
      void pullAndApplyCloudSessions(token)
      showToast({ key: 'cloudSyncEnabled' })
    } catch (err) {
      showToast({
        key: 'cloudSyncFailed',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    } finally {
      setSyncingCloud(false)
    }
  }

  if (device) {
    return (
      <div className={styles.accountPanel}>
        <div className={styles.fieldLabel}>{t('accountDeviceLogin')}</div>
        <div className={styles.commandCode}>{t('accountDeviceCode', { code: device.userCode })}</div>
        <div className={styles.fieldHint}>{t('accountDeviceHint')}</div>
        <div className={styles.panelActions}>
          <a
            className={styles.pfLink}
            href={device.verifyUrl}
            target="_blank"
            rel="noreferrer"
          >
            {t('accountDeviceOpen')}
          </a>
          <span className={styles.fieldHint}>{t('accountDeviceWaiting')}</span>
          <Button variant="outlined" size="m" onClick={() => setDevice(null)}>
            {t('accountDeviceCancel')}
          </Button>
        </div>
      </div>
    )
  }

  const isPf = config?.parseflowEnabled === true

  if (!user) {
    return (
      <div className={styles.accountPanel}>
        {isPf ? (
          <>
            <div className={styles.fieldLabel}>{t('accountPfTitle')}</div>
            <div className={styles.fieldHint}>{t('accountPfSignupGuide')}</div>
            <a
              className={styles.pfLink}
              href={config.signupUrl}
              target="_blank"
              rel="noreferrer"
            >
              {t('accountPfSignupLink')}
            </a>
          </>
        ) : (
          <div className={styles.fieldHint}>{t('accountLoginRequired')}</div>
        )}
        {isPf ? <div className={styles.fieldLabel}>{t('accountPfPasswordLogin')}</div> : null}
        <div className={styles.field}>
          <label className={styles.fieldLabel}>{t('accountUsername')}</label>
          <input
            className={styles.fieldInput}
            value={username}
            autoComplete="username"
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.fieldLabel}>{t('accountPassword')}</label>
          <input
            className={styles.fieldInput}
            type="password"
            value={password}
            autoComplete={!isPf && mode === 'register' ? 'new-password' : 'current-password'}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                void submit()
              }
            }}
          />
        </div>
        {error ? <div className={styles.error}>{error}</div> : null}
        <div className={styles.panelActions}>
          <Button variant="primary" size="m" disabled={busy} onClick={() => void submit()}>
            {t(!isPf && mode === 'register' ? 'accountRegister' : 'accountLogin')}
          </Button>
          {config && !isPf ? (
            <Button
              variant="outlined"
              size="m"
              disabled={busy}
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login')
                setError('')
              }}
            >
              {t(mode === 'login' ? 'accountRegister' : 'accountLogin')}
            </Button>
          ) : null}
          {config?.deviceAuthEnabled ? (
            <Button variant="outlined" size="m" disabled={busy} onClick={() => void startDevice()}>
              {t('accountDeviceLogin')}
            </Button>
          ) : null}
        </div>
        {deviceError ? <div className={styles.error}>{deviceError}</div> : null}
      </div>
    )
  }

  return (
    <div className={styles.accountPanel}>
      <div className={styles.fieldHint}>{t('accountSignedInAs', { username: user.username })}</div>
      {syncing ? <div className={styles.usageText}>{t('cloudSyncInProgress')}</div> : null}
      {usage ? (
        <div className={styles.usagePanel}>
          <div className={styles.usageText}>
            {t('cloudStorageUsage', {
              used: usage.usedMB.toFixed(2),
              limit: usage.limitMB.toFixed(2),
            })}
          </div>
          <div className={styles.usageText}>
            {t('cloudStorageBreakdown', {
              sessions: (usage.sessionsBytes / 1024 / 1024).toFixed(2),
              data: (usage.dataBytes / 1024 / 1024).toFixed(2),
            })}
          </div>
          <div className={styles.usageTrack} role="progressbar" aria-valuenow={usage.percent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${usage.percent}%` }} />
          </div>
        </div>
      ) : null}
      <div className={styles.switchRow}>
        <div className={styles.switchInfo}>
          <div className={styles.switchTitle}>{t('cloudSync')}</div>
          <div className={styles.switchDesc}>
            {isPf ? t('cloudSyncPfDescription') : t('cloudSyncDescription')}
          </div>
        </div>
        <div className={styles.panelActions}>
          {cloudSync ? (
            <Button
              variant="outlined"
              size="s"
              disabled={syncingCloud}
              onClick={() => void toggleCloudSync()}
            >
              {t(syncingCloud ? 'cloudSyncSyncing' : 'cloudSyncSyncNow')}
            </Button>
          ) : null}
          {cloudSync ? (
            <Button
              variant="dangerOutlined"
              size="s"
              onClick={() => {
                dismissAutoSync(user?.id)
                setCloudSync(false)
              }}
            >
              {t('cloudSyncDisable')}
            </Button>
          ) : null}
          <Button
            variant="outlined"
            size="m"
            disabled={cloudSync || syncingCloud}
            onClick={() => void toggleCloudSync()}
          >
            {t(syncingCloud ? 'cloudSyncSyncing' : cloudSync ? 'cloudSyncEnabledShort' : 'cloudSync')}
          </Button>
        </div>
      </div>
      <div className={styles.switchRow}>
        <div className={styles.switchInfo}>
          <div className={styles.switchTitle}>{t('cloudConfigTitle')}</div>
          <div className={styles.switchDesc}>{t('cloudConfigDesc')}</div>
        </div>
        <div className={styles.panelActions}>
          <Button variant="outlined" size="s" disabled={savingConfig} onClick={() => void handleSaveCloudConfig()}>
            {t('cloudConfigSave')}
          </Button>
          {cloudConfigSaved ? (
            <Button variant="outlined" size="s" disabled={savingConfig} onClick={() => void handleRestoreCloudConfig()}>
              {t('cloudConfigRestore')}
            </Button>
          ) : null}
          {cloudConfigSaved ? (
            <Button variant="dangerOutlined" size="s" disabled={savingConfig} onClick={() => void handleDeleteCloudConfig()}>
              {t('cloudConfigRemove')}
            </Button>
          ) : null}
        </div>
      </div>
      <ShareManage token={token || ''} />
      <div className={styles.panelActions}>
        <Button
          variant="outlined"
          size="m"
          onClick={logoutAccount}
        >
          {t('accountLogout')}
        </Button>
      </div>
    </div>
  )
}
