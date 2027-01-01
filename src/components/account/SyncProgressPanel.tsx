import { useEffect } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  dismissCloudSyncStatus,
  useCloudSyncState,
} from '../../services/chat/cloudSyncState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import styles from './SyncProgressPanel.module.css'

/** 云端同步进度浮层：实时展示下载/上传的对话数与百分比 */
export const SyncProgressPanel = () => {
  const t = useTranslate()
  const sync = useCloudSyncState()
  const { active, visible, phase, processed, total, bytesProcessed, bytesTotal, currentTitle, error, finishedAt } = sync

  useEffect(() => {
    if (phase !== 'done') {
      return
    }
    const timer = setTimeout(() => dismissCloudSyncStatus(), 2200)
    return () => clearTimeout(timer)
  }, [phase, finishedAt])

  if (!visible || phase === 'idle') {
    return null
  }

  const percent = phase === 'done'
    ? 100
    : total > 0
      ? Math.min(100, Math.round((processed / total) * 100))
      : 0
  const title = phase === 'uploading'
    ? t('syncProgressUploading')
    : phase === 'done'
      ? t('syncProgressDone')
      : phase === 'error'
        ? t('syncProgressFailedTitle')
        : t('syncProgressDownloading')

  const handleOpenCleanup = () => {
    dismissCloudSyncStatus()
    openSettings('account')
  }

  return (
    <div
      className={styles.panel}
      role="status"
      aria-live="polite"
      data-phase={phase}
    >
      <div className={styles.head}>
        <span className={styles.title}>
          {phase === 'done' ? <span className={styles.check} aria-hidden="true" /> : null}
          {phase === 'error' ? <span className={styles.warn} aria-hidden="true">!</span> : null}
          {active ? <span className={styles.pulse} aria-hidden="true" /> : null}
          {title}
        </span>
        {phase === 'done' || phase === 'error' ? (
          <button
            type="button"
            className={styles.close}
            aria-label={t('close')}
            onClick={dismissCloudSyncStatus}
          >
            ×
          </button>
        ) : (
          <span className={styles.percent}>{percent}%</span>
        )}
      </div>

      {phase === 'error' && error ? (
        <div className={styles.errorBody}>
          <p className={styles.message}>
            {error.quota
              ? t('syncQuotaMessage')
              : t('syncProgressFailed', { message: error.message })}
          </p>
          {error.quota ? (
            <button type="button" className={styles.action} onClick={handleOpenCleanup}>
              {t('syncQuotaAction')}
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div
            className={styles.track}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total || 100}
            aria-valuenow={total ? processed : percent}
            aria-label={title}
          >
            <span className={styles.fill} style={{ width: `${percent}%` }} />
          </div>
          <div className={styles.meta}>
            <span className={styles.count}>
              {total > 0
                ? t('syncProgressCount', { processed: Math.min(processed, total), total })
                : t('syncProgressPreparing')}
            </span>
            {bytesTotal > 0 ? (
              <span className={styles.bytes}>
                {formatBytes(bytesProcessed)} / {formatBytes(bytesTotal)}
              </span>
            ) : null}
          </div>
          {active && currentTitle ? (
            <div className={styles.current} title={currentTitle}>{currentTitle}</div>
          ) : null}
        </>
      )}
    </div>
  )
}

const formatBytes = (bytes: number) => {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
