import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { loginAccount, logoutAccount, registerAccount } from '../../services/account.js'
import { useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

export const AccountSettings = () => {
  const t = useTranslate()
  const user = useSettings((state) => state.accountUser)
  const cloudSync = useSettings((state) => state.cloudSync)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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

  if (!user) {
    return (
      <div className={styles.accountPanel}>
        <div className={styles.fieldHint}>{t('accountLoginRequired')}</div>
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
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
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
            {t(mode === 'register' ? 'accountRegister' : 'accountLogin')}
          </Button>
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
        </div>
      </div>
    )
  }

  return (
    <div className={styles.accountPanel}>
      <div className={styles.fieldHint}>{t('accountSignedInAs', { username: user.username })}</div>
      <div className={styles.switchRow}>
        <div className={styles.switchInfo}>
          <div className={styles.switchTitle}>{t('cloudSync')}</div>
          <div className={styles.switchDesc}>{t('cloudSyncDescription')}</div>
        </div>
        <Button
          variant="outlined"
          size="m"
          onClick={() => {
            showToast({ key: 'cloudSyncNotReady' })
          }}
          disabled={cloudSync}
        >
          {t('cloudSync')}
        </Button>
      </div>
      <div className={styles.panelActions}>
        <Button variant="outlined" size="m" onClick={logoutAccount}>
          {t('accountLogout')}
        </Button>
      </div>
    </div>
  )
}
