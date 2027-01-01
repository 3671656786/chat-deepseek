import { useCallback, useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { fetchCloudUsage, type CloudUsage } from '../../services/account.js'
import { logoutAccount } from '../../services/accountSession.js'
import { useSettings } from '../../services/settings.js'
import { syncNow } from '../../services/chat/cloudSyncScheduler.js'
import { useCloudSyncState } from '../../services/chat/cloudSyncState.js'
import { ShareManage } from './ShareManage.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

const formatMB = (bytes: number) => (bytes / 1024 / 1024).toFixed(2)

export const AccountSettings = () => {
  const t = useTranslate()
  const user = useSettings((state) => state.accountUser)
  const token = useSettings((state) => state.accountToken)
  const [usage, setUsage] = useState<CloudUsage | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const sync = useCloudSyncState()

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
    if (token) {
      void refreshUsage(token)
    } else {
      setUsage(null)
    }
  }, [token, sync.completion, refreshUsage])

  const handleSyncNow = async () => {
    if (busy || sync.active) {
      return
    }
    setBusy(true)
    try {
      await syncNow()
      await refreshUsage(token)
      showToast({ key: 'cloudSyncNowDone' })
    } catch {
      // 错误已显示在同步进度面板
    } finally {
      setBusy(false)
    }
  }

  const handleLogout = async () => {
    if (loggingOut) {
      return
    }
    setLoggingOut(true)
    try {
      await logoutAccount()
      setConfirmLogout(false)
    } finally {
      setLoggingOut(false)
    }
  }

  if (!user) {
    return null
  }

  const percent = usage ? Math.min(100, usage.percent) : 0
  const nearLimit = percent >= 85
  const total = Math.max(1, sync.total)
  const progress = sync.phase === 'done' ? 100 : Math.min(100, Math.round((sync.processed / total) * 100))
  const phaseLabel = sync.phase === 'uploading' ? t('syncProgressUploading') : t('syncProgressDownloading')

  const initial = user.username.trim().slice(0, 1).toUpperCase() || 'U'

  return (
    <div className={styles.accountPanel}>
      <div className={styles.accountHero}>
        <div className={styles.avatar}>{initial}</div>
        <div className={styles.accountHeroInfo}>
          <div className={styles.accountName}>{user.username}</div>
          <div className={styles.fieldHint}>{t('accountAutoSyncDesc')}</div>
        </div>
      </div>

      {usage ? (
        <div className={styles.usagePanel}>
          <div className={styles.usageHeader}>
            <span className={styles.usageTitle}>{t('cloudStorageTitle')}</span>
            <span className={styles.usageValue}>
              {t('cloudStorageUsage', {
                used: formatMB(usage.usedBytes),
                limit: usage.limitMB.toFixed(0),
              })}
            </span>
          </div>
          <div
            className={styles.usageTrack}
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span
              className={nearLimit ? styles.usageFillWarn : styles.usageFill}
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className={styles.usageFooter}>
            <span>
              {t('cloudStorageBreakdown', {
                sessions: formatMB(usage.sessionsBytes),
                data: formatMB(usage.dataBytes),
              })}
            </span>
            <span>{percent.toFixed(1)}%</span>
          </div>
          {nearLimit ? <div className={styles.usageWarning}>{t('cloudStorageNearlyFull')}</div> : null}
        </div>
      ) : null}

      <div className={styles.syncCard}>
        <div className={styles.syncCardHead}>
          <div>
            <div className={styles.switchTitle}>{t('cloudSync')}</div>
            <div className={styles.switchDesc}>{t('cloudSyncPfDescription')}</div>
          </div>
          <Button
            variant="outlined"
            size="s"
            disabled={busy || sync.active}
            onClick={() => void handleSyncNow()}
          >
            {sync.active || busy ? t('cloudSyncSyncing') : t('cloudSyncSyncNow')}
          </Button>
        </div>
        {sync.active ? (
          <div className={styles.syncProgress}>
            <div className={styles.syncProgressMeta}>
              <span>{phaseLabel}</span>
              <span>
                {t('syncProgressCount', { processed: sync.processed, total: sync.total })}
              </span>
            </div>
            <div
              className={styles.syncTrack}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <span style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : null}
        <div className={styles.fieldHint}>{t('accountConfigAutoSaved')}</div>
      </div>

      <ShareManage token={token || ''} />

      <div className={styles.logoutRow}>
        <Button variant="dangerOutlined" size="m" onClick={() => setConfirmLogout(true)}>
          {t('accountLogout')}
        </Button>
      </div>

      {confirmLogout ? (
        <Modal
          title={t('accountLogoutConfirmTitle')}
          onClose={() => {
            if (!loggingOut) {
              setConfirmLogout(false)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={loggingOut} onClick={() => setConfirmLogout(false)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" disabled={loggingOut} onClick={() => void handleLogout()}>
                {t('accountLogoutConfirm')}
              </Button>
            </>
          }
        >
          <div className={styles.importConfirmText}>{t('accountLogoutConfirmDesc')}</div>
        </Modal>
      ) : null}
    </div>
  )
}
