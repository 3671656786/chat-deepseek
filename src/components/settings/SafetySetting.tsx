import { useEffect, useState } from 'react'
import { setSafetyCheck, useSettings } from '../../services/settings.js'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './Settings.module.css'

const READ_SECONDS = 10

/** 模型安全校验：默认开启；关闭前必须阅读警告满 10 秒 */
export const SafetySetting = () => {
  const t = useTranslate()
  const enabled = useSettings((state) => state.safetyCheck)
  const [confirming, setConfirming] = useState(false)
  const [remaining, setRemaining] = useState(READ_SECONDS)

  useEffect(() => {
    if (!confirming) {
      return
    }
    setRemaining(READ_SECONDS)
    const started = Date.now()
    const timer = setInterval(() => {
      const left = Math.max(0, READ_SECONDS - Math.floor((Date.now() - started) / 1000))
      setRemaining(left)
      if (left === 0) {
        clearInterval(timer)
      }
    }, 200)
    return () => clearInterval(timer)
  }, [confirming])

  return (
    <>
      <div className={styles.switchRow}>
        <div className={styles.switchInfo}>
          <div className={styles.switchTitle}>{t('modelSafety')}</div>
          <div className={styles.switchDesc}>{t('modelSafetyDesc')}</div>
        </div>
        <Button
          variant="outlined"
          size="m"
          onClick={() => {
            if (enabled) {
              setConfirming(true)
            } else {
              setSafetyCheck(true)
            }
          }}
        >
          {t(enabled ? 'modelSafetyOff' : 'modelSafetyOn')}
        </Button>
      </div>
      {confirming ? (
        <Modal
          title={t('modelSafetyWarningTitle')}
          closable
          mainClassName={styles.deleteConfirm}
          onClose={() => setConfirming(false)}
          footer={
            <div className={styles.deleteActions}>
              <Button variant="outlined" size="m" autoFocus onClick={() => setConfirming(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                size="m"
                disabled={remaining > 0}
                onClick={() => {
                  setSafetyCheck(false)
                  setConfirming(false)
                }}
              >
                {remaining > 0 ? t('modelSafetyReadWait', { seconds: remaining }) : t('modelSafetyConfirmOff')}
              </Button>
            </div>
          }
        >
          <div className={styles.importConfirmText}>{t('modelSafetyWarning')}</div>
        </Modal>
      ) : null}
    </>
  )
}
