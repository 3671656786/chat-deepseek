import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { copyText } from '../../utils/clipboard.js'
import * as db from '../../services/chat/db.js'
import { createShare, shareUrl } from '../../services/share.js'
import { useSettings } from '../../services/settings.js'
import { IconPanelLeftOutline16, IconSearchOutline16, IconSettingsOutline16, NewChatIcon } from '../base/icons.js'
import { openSearch } from '../search/conversationSearchState.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { groupSessions } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => groupSessions(sessions, now, t), [sessions, now, t])
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [sharePending, setSharePending] = useState(false)
  const [shareLink, setShareLink] = useState('')
  const [copied, setCopied] = useState(false)
  const token = useSettings((state) => state.accountToken)
  const username = useSettings((state) => state.accountUser?.username || '')

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleCreateShare = async () => {
    if (!token || sharePending || selectedIds.length === 0) {
      return
    }
    setSharePending(true)
    try {
      const payload = await Promise.all(selectedIds.map((id) => db.loadSession(id)))
      const result = await createShare(token, payload.filter(Boolean), username)
      setShareLink(shareUrl(result.id))
      setSelectMode(false)
      setSelectedIds([])
    } catch (err) {
      showToast({
        key: 'shareCreateFailed',
        type: 'error',
        params: { message: err instanceof Error ? err.message : String(err) },
      })
    } finally {
      setSharePending(false)
    }
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
      <div className={styles.top}>
        <div className={styles.appName}>API-chat</div>
        <div className={styles.topActions}>
          <IconButton
            size="m"
            icon={<IconSearchOutline16 />}
            tooltip={t('conversationSearch')}
            tooltipPlacement="bottom"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect()
              openSearch({ top: rect.bottom, left: rect.left - 260 })
            }}
          />
          <IconButton
            size="m"
            icon={<IconPanelLeftOutline16 />}
            tooltip={t('collapseSiderbarButton')}
            tooltipPlacement="bottom"
            onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
          />
        </div>
      </div>
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {groups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>{group.label}</div>
              {group.sessions.map((session) => (
                <SessionItem
                  key={session.id}
                  session={session}
                  active={session.id === activeId}
                  onDelete={() => setDeleting(session)}
                  selectMode={selectMode}
                  selected={selectedIds.includes(session.id)}
                  onToggleSelect={() => toggleSelect(session.id)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className={styles.bottom}>
        {selectMode ? (
          <div className={styles.shareBar}>
            <button
              type="button"
              className={`${styles.shareBarItem} ${styles.shareSelectAll}`}
              onClick={() =>
                setSelectedIds(selectedIds.length === sessions.length ? [] : sessions.map((s) => s.id))
              }
            >
              {t('shareSelectAll')}
            </button>
            <span className={styles.shareBarCount}>{t('shareSelected', { count: selectedIds.length })}</span>
            <Button
              variant="outlined"
              size="s"
              block
              className={styles.shareCancel}
              onClick={() => {
                setSelectMode(false)
                setSelectedIds([])
              }}
            >
              {t('shareCancel')}
            </Button>
            <Button
              variant="primary"
              size="s"
              block
              className={styles.shareCreate}
              disabled={sharePending || selectedIds.length === 0}
              onClick={() => void handleCreateShare()}
            >
              {t('shareCreate')}
            </Button>
          </div>
        ) : (
          <div className={styles.bottomRow}>
            <button
              type="button"
              className={styles.accountBtn}
              title={username}
              onClick={() => openSettings('account')}
            >
              <span className={styles.accountAvatar}>
                {(username.trim().slice(0, 1) || 'U').toUpperCase()}
              </span>
              <span className={styles.accountName}>{username || t('settings')}</span>
            </button>
            <IconButton
              size="m"
              icon={<IconSettingsOutline16 />}
              tooltip={t('settings')}
              tooltipPlacement="bottom"
              onClick={() => openSettings('general')}
            />
            <IconButton
              size="m"
              icon={<span className={styles.selectIcon}>☑</span>}
              tooltip={t('shareSelectMode')}
              tooltipPlacement="bottom"
              onClick={() => {
                setSelectMode(true)
                setSelectedIds([])
              }}
            />
          </div>
        )}
      </div>
      {shareLink ? (
        <Modal
          title={t('shareCreated')}
          closable
          onClose={() => {
            setShareLink('')
            setCopied(false)
          }}
          footer={
            <>
              <Button variant="outlined" onClick={() => {
                setShareLink('')
                setCopied(false)
              }}>
                {t('close')}
              </Button>
              <Button variant="primary" onClick={async () => {
                if (await copyText(shareLink)) {
                  setCopied(true)
                }
              }}>
                {t(copied ? 'copied' : 'shareCopy')}
              </Button>
            </>
          }
        >
          <div className={styles.fieldHint}>{t('shareExpires')}</div>
          <div className={styles.shareLinkBox}>{shareLink}</div>
          <a className={styles.shareLinkOpen} href={shareLink} target="_blank" rel="noreferrer">
            {t('shareOpen')}
          </a>
        </Modal>
      ) : null}
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer}>
        <Sider mobile />
      </div>
    </>
  )
}
