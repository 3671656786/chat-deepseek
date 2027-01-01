import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  fetchAuthConfig,
  pollDeviceAuth,
  startDeviceAuth,
  type AuthConfig,
  type DeviceStart,
} from '../../services/account.js'
import {
  completeLogin,
  loginWithPassword,
  registerWithPassword,
} from '../../services/accountSession.js'
import { Button } from '../base/Button.js'
import styles from './LoginView.module.css'

/** 登录门禁：未登录不可进入对话页，API Key 也不在本机保存 */
export const LoginView = () => {
  const t = useTranslate()
  const [config, setConfig] = useState<AuthConfig | null>(null)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [device, setDevice] = useState<DeviceStart | null>(null)
  const [deviceError, setDeviceError] = useState('')
  const usernameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void fetchAuthConfig()
      .then((value) => setConfig(value))
      .catch(() => setConfig(null))
  }, [])

  useEffect(() => {
    usernameRef.current?.focus()
  }, [])

  const isPf = config?.parseflowEnabled === true

  const submit = async () => {
    if (!username.trim() || !password || busy) {
      return
    }
    setBusy(true)
    setError('')
    try {
      if (!isPf && mode === 'register') {
        await registerWithPassword(username.trim(), password)
      } else {
        await loginWithPassword(username.trim(), password)
      }
      setPassword('')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message) {
        setError(t(mode === 'register' && !isPf ? 'accountRegisterFailed' : 'accountLoginFailed', { message }))
      }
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
      setDeviceError(
        t('accountDeviceFailed', { message: err instanceof Error ? err.message : String(err) })
      )
    } finally {
      setBusy(false)
    }
  }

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
          setDevice(null)
          await completeLogin(result.token, result.user)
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
          setDeviceError(
            t('accountDeviceFailed', {
              message: err instanceof Error ? err.message : String(err),
            })
          )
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

  return (
    <div className={styles.page}>
      <div className={styles.glow} aria-hidden="true" />
      <div className={styles.shell}>
        <section className={styles.brandPane}>
          <div className={styles.brandMark}>
            <span className={styles.brandDot} />
            API-chat
          </div>
          <h1 className={styles.brandTitle}>{t('loginBrandTitle')}</h1>
          <p className={styles.brandDesc}>{t('loginBrandDesc')}</p>
          <ul className={styles.featureList}>
            <li>{t('loginFeatureSync')}</li>
            <li>{t('loginFeatureSecurity')}</li>
            <li>{t('loginFeatureMultiDevice')}</li>
          </ul>
        </section>

        <section className={styles.card}>
          {device ? (
            <div className={styles.devicePanel}>
              <div className={styles.cardTitle}>{t('accountDeviceLogin')}</div>
              <div className={styles.deviceCode}>{device.userCode}</div>
              <div className={styles.hint}>{t('accountDeviceHint')}</div>
              <div className={styles.deviceActions}>
                <a className={styles.linkButton} href={device.verifyUrl} target="_blank" rel="noreferrer">
                  {t('accountDeviceOpen')}
                </a>
                <Button variant="outlined" size="m" onClick={() => setDevice(null)}>
                  {t('accountDeviceCancel')}
                </Button>
              </div>
              <div className={styles.waiting}>
                <span className={styles.spinner} aria-hidden="true" />
                {t('accountDeviceWaiting')}
              </div>
            </div>
          ) : (
            <>
              <div className={styles.cardHead}>
                <h2 className={styles.cardTitle}>
                  {t(!isPf && mode === 'register' ? 'loginRegisterTitle' : 'loginTitle')}
                </h2>
                <p className={styles.hint}>
                  {t(!isPf && mode === 'register' ? 'loginRegisterSubtitle' : 'loginSubtitle')}
                </p>
              </div>

              {isPf ? (
                <div className={styles.pfBox}>
                  <div className={styles.pfTitle}>{t('accountPfTitle')}</div>
                  <div className={styles.hint}>{t('accountPfSignupGuide')}</div>
                  <a
                    className={styles.pfLink}
                    href={config?.signupUrl || 'https://api.xiaoqirui.top/'}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('accountPfSignupLink')}
                  </a>
                </div>
              ) : null}

              <form
                className={styles.form}
                onSubmit={(event) => {
                  event.preventDefault()
                  void submit()
                }}
              >
                {isPf ? <div className={styles.dividerText}>{t('accountPfPasswordLogin')}</div> : null}
                <label className={styles.field}>
                  <span className={styles.label}>{t('accountUsername')}</span>
                  <input
                    ref={usernameRef}
                    className={styles.input}
                    value={username}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={t('accountUsernamePlaceholder')}
                    onChange={(event) => setUsername(event.target.value)}
                  />
                </label>
                <label className={styles.field}>
                  <span className={styles.label}>{t('accountPassword')}</span>
                  <input
                    className={styles.input}
                    type="password"
                    value={password}
                    autoComplete={!isPf && mode === 'register' ? 'new-password' : 'current-password'}
                    placeholder={t('accountPasswordPlaceholder')}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                {error ? <div className={styles.error} role="alert">{error}</div> : null}
                <button className={styles.submit} type="submit" disabled={busy || !username.trim() || !password}>
                  {busy
                    ? t('loginSubmitting')
                    : t(!isPf && mode === 'register' ? 'loginRegisterSubmit' : 'loginSubmit')}
                </button>
              </form>

              <div className={styles.actionsRow}>
                {config && !isPf ? (
                  <button
                    type="button"
                    className={styles.textButton}
                    disabled={busy}
                    onClick={() => {
                      setMode(mode === 'login' ? 'register' : 'login')
                      setError('')
                    }}
                  >
                    {t(mode === 'login' ? 'loginGoRegister' : 'loginGoLogin')}
                  </button>
                ) : (
                  <span />
                )}
                {config?.deviceAuthEnabled ? (
                  <button
                    type="button"
                    className={styles.textButton}
                    disabled={busy}
                    onClick={() => void startDevice()}
                  >
                    {t('accountDeviceLogin')}
                  </button>
                ) : null}
              </div>
              {deviceError ? <div className={styles.error} role="alert">{deviceError}</div> : null}

              <div className={styles.securityNote}>{t('loginSecurityNote')}</div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

/** 启动时校验登录态 / 恢复账号数据的过渡页，避免闪烁登录页 */
export const SplashScreen = ({ label }: { label: string }) => (
  <div className={styles.page}>
    <div className={styles.glow} aria-hidden="true" />
    <div className={styles.splash} role="status" aria-live="polite">
      <div className={styles.brandMark}>
        <span className={styles.brandDot} />
        API-chat
      </div>
      <span className={styles.spinner} aria-hidden="true" />
      <span className={styles.splashText}>{label}</span>
    </div>
  </div>
)

/** 恢复登录状态失败时的重试页 */
export const AccountErrorView = ({ message, onRetry }: { message: string; onRetry: () => void }) => {
  const t = useTranslate()
  return (
    <div className={styles.page}>
      <div className={styles.glow} aria-hidden="true" />
      <div className={styles.card} role="alert">
        <div className={styles.cardHead}>
          <h2 className={styles.cardTitle}>{t('loginRestoreFailedTitle')}</h2>
          <p className={styles.hint}>{t('loginRestoreFailed', { message })}</p>
        </div>
        <button type="button" className={styles.submit} onClick={onRetry}>
          {t('retry')}
        </button>
      </div>
    </div>
  )
}
