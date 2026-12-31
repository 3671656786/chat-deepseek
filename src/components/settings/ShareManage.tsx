import { useCallback, useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { deleteShare, listShares, shareUrl, type ShareItem } from '../../services/share.js'
import { copyText } from '../../utils/clipboard.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

/** 账号面板中的「已分享的对话」：查看、复制链接与取消分享 */
export const ShareManage = ({ token }: { token: string }) => {
  const t = useTranslate()
  const [shares, setShares] = useState<ShareItem[]>([])
  const [pendingId, setPendingId] = useState('')
  const [confirmId, setConfirmId] = useState('')

  const refresh = useCallback(async () => {
    try {
      setShares(await listShares(token))
    } catch (err) {
      showToast({
        key: 'shareCreateFailed',
        type: 'error',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    }
  }, [token])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const revoke = async (id: string) => {
    setPendingId(id)
    try {
      await deleteShare(token, id)
      setConfirmId('')
      await refresh()
    } catch (err) {
      showToast({
        key: 'shareCreateFailed',
        type: 'error',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    } finally {
      setPendingId('')
    }
  }

  return (
    <div className={styles.shareManage}>
      <div className={styles.fieldLabel}>{t('shareManageTitle')}</div>
      {shares.length === 0 ? (
        <div className={styles.fieldHint}>{t('shareManageEmpty')}</div>
      ) : (
        shares.map((item) => (
          <div key={item.id} className={styles.shareManageRow}>
            <div className={styles.shareManageInfo}>
              <div className={styles.shareManageTitle}>{item.title || t('untitledChat')}</div>
              <div className={styles.fieldHint}>
                {item.count > 1 ? `${item.count} 组对话 · ` : ''}
                {new Date(item.expiresAt).toLocaleDateString()} {t('shareExpires')}
              </div>
            </div>
            <div className={styles.shareManageActions}>
              <Button
                variant="outlined"
                size="s"
                onClick={() => window.open(shareUrl(item.id), '_blank', 'noopener,noreferrer')}
              >
                {t('shareOpenLink')}
              </Button>
              <Button
                variant="outlined"
                size="s"
                onClick={async () => {
                  if (await copyText(shareUrl(item.id))) {
                    showToast({ key: 'shareCopied' })
                  }
                }}
              >
                {t('shareCopy')}
              </Button>
              <Button
                variant="dangerOutlined"
                size="s"
                disabled={pendingId === item.id}
                onClick={() => setConfirmId(item.id)}
              >
                {t('shareRevoke')}
              </Button>
            </div>
          </div>
        ))
      )}
      {confirmId ? (
        <Modal
          title={t('shareRevoke')}
          closable
          onClose={() => setConfirmId('')}
          footer={
            <>
              <Button variant="outlined" onClick={() => setConfirmId('')}>
                {t('shareCancel')}
              </Button>
              <Button
                variant="danger"
                disabled={pendingId === confirmId}
                onClick={() => void revoke(confirmId)}
              >
                {t('shareRevoke')}
              </Button>
            </>
          }
        >
          {t('shareRevokeConfirm')}
        </Modal>
      ) : null}
    </div>
  )
}
