import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { loadSession } from '../../services/chat/db.js'
import type { Session } from '../../services/chat/types.js'
import { useSettings } from '../../services/settings.js'
import { createShare, shareUrl } from '../../services/share.js'
import { copyText } from '../../utils/clipboard.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { IconShareOutline16 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './AssistantMessage.module.css'

/** 分享入口：生成当前对话的只读分享链接（消息操作区与顶部栏共用） */
export const MessageShareButton = ({
  sessionId,
  session: directSession,
}: {
  sessionId?: string
  session?: Session
}) => {
  const t = useTranslate()
  const token = useSettings((state) => state.accountToken)
  const username = useSettings((state) => state.accountUser?.username || '')
  const [pending, setPending] = useState(false)
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)

  const handleShare = async () => {
    if (!token) {
      showToast({ key: 'accountLoginRequired', type: 'error' })
      return
    }
    if (pending) {
      return
    }
    setPending(true)
    try {
      const target = directSession || (sessionId ? await loadSession(sessionId) : null)
      if (!target) {
        return
      }
      const result = await createShare(token, [target], username)
      setLink(shareUrl(result.id))
      setCopied(false)
    } catch (err) {
      showToast({
        key: 'shareCreateFailed',
        type: 'error',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <IconButton
        icon={<IconShareOutline16 />}
        tooltip={t(token ? 'messageShare' : 'accountLoginRequired')}
        tooltipPlacement="bottom"
        disabled={!token || pending}
        onClick={() => void handleShare()}
      />
      {link ? (
        <Modal
          title={t('shareCreated')}
          closable
          className={styles.usageModal}
          onClose={() => {
            setLink('')
            setCopied(false)
          }}
          footer={
            <>
              <Button variant="outlined" onClick={() => setLink('')}>
                {t('close')}
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  if (await copyText(link)) {
                    setCopied(true)
                  }
                }}
              >
                {t(copied ? 'shareCopied' : 'shareCopy')}
              </Button>
            </>
          }
        >
          <div className={styles.usageHint}>{t('shareExpires')}</div>
          <div className={styles.shareLinkBox}>{link}</div>
          <a className={styles.shareLinkOpen} href={link} target="_blank" rel="noreferrer">
            {t('shareOpen')}
          </a>
        </Modal>
      ) : null}
    </>
  )
}
