import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { fetchPublicShare, shareUrl, type PublicShare, type SharedMessage } from '../../services/share.js'
import { copyText } from '../../utils/clipboard.js'
import { importSharedSessions } from '../../services/share/importShared.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { IconPanelLeftOutline16 } from '../base/icons.js'
import { Markdown } from '../markdown/Markdown.js'
import { showToast } from '../base/toastState.js'
import styles from './ShareView.module.css'

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`

const MessageBody = ({ message }: { message: SharedMessage }) => {
  const t = useTranslate()
  const blocks = Array.isArray(message.blocks) ? message.blocks : []
  const fromBlocks = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text || '')
    .join('\n')
  const text = fromBlocks || message.content || ''
  const thinking = blocks
    .filter((b) => b.type === 'thinking' && b.thinking)
    .map((b) => b.thinking || '')
    .join('\n')
  const elapsed = blocks.find((b) => b.type === 'thinking' && b.elapsedSeconds)?.elapsedSeconds

  return (
    <div className={message.role === 'user' ? styles.userRow : styles.assistantRow}>
      {message.role === 'user' ? (
        <div className={styles.userBubble}>
          {Array.isArray(message.files) && message.files.length > 0 ? (
            <div className={styles.fileList}>
              {message.files.map((f, i) => (
                <div key={`${f.name}-${i}`} className={styles.fileCard}>
                  <span className={styles.fileIcon}>TXT</span>
                  <span className={styles.fileMeta}>
                    <span className={styles.fileName}>{f.name}</span>
                    <span className={styles.fileSize}>{formatSize(f.size || 0)}</span>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          {text ? <div className={styles.userText}>{text}</div> : null}
        </div>
      ) : (
        <div className={styles.assistantBody}>
          {thinking ? (
            <details className={styles.thinking}>
              <summary>
                {t('messageThinkDuration', { count: elapsed || 1 })}
              </summary>
              <div className={styles.thinkingText}>{thinking}</div>
            </details>
          ) : null}
          <Markdown content={text} loading={false} cacheKey={message.id} disableLink={false} />
        </div>
      )}
    </div>
  )
}

/** 仿官方的只读分享页：/share/<id>，保留侧栏会话列表、免责提示与底部输入框占位 */
export const ShareView = ({ shareId }: { shareId: string }) => {
  const t = useTranslate()
  const [share, setShare] = useState<PublicShare | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeId, setActiveId] = useState('')
  const [sideOpen, setSideOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [importing, setImporting] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchPublicShare(shareId)
      .then((data) => {
        if (cancelled) {
          return
        }
        if (!data) {
          setError(t('shareInvalid'))
        } else {
          setShare(data)
          setActiveId(data.sessions[0]?.id || '')
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [shareId, t])

  const activeSession = useMemo(
    () => share?.sessions.find((s) => s.id === activeId) || share?.sessions[0] || null,
    [share, activeId]
  )

  if (loading) {
    return <div className={styles.state}>{t('sessionLoading')}</div>
  }
  if (error || !share || !activeSession) {
    return <div className={styles.state}>{error || t('shareInvalid')}</div>
  }

  const owner = share.username || t('shareAnonymous')
  const link = shareUrl(share.id)

  const handleImport = async () => {
    if (importing) {
      return
    }
    setImporting(true)
    try {
      const ids = await importSharedSessions(share)
      const params = new URLSearchParams({ import: ids[0] || '' })
      if (draft.trim()) {
        params.set('prompt', draft.trim())
      }
      window.location.href = `/?${params.toString()}`
    } catch (err) {
      showToast({ key: 'shareCreateFailed', type: 'error', params: { message: err instanceof Error ? err.message : String(err) } })
      setImporting(false)
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <IconButton
            size="m"
            icon={<IconPanelLeftOutline16 />}
            tooltip={t('collapseSiderbarButton')}
            onClick={() => setSideOpen((v) => !v)}
          />
          <span className={styles.headerTitle}>{t('sharedBy', { username: owner })}</span>
        </div>
        <Button
          variant="outlined"
          size="s"
          onClick={async () => {
            if (await copyText(link)) {
              showToast({ key: 'shareCopied' })
            }
          }}
        >
          {t('shareCopy')}
        </Button>
      </header>
      <div className={styles.body}>
        <aside className={`${styles.sider} ${sideOpen ? styles.siderOpen : ''}`}>
          <div className={styles.newChatMock}>{t('newChat')}</div>
          <div className={styles.sideSection}>{t('sharedConversation')}</div>
          {share.sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`${styles.sideItem} ${s.id === activeSession.id ? styles.sideItemActive : ''}`}
              onClick={() => {
                setActiveId(s.id)
                setSideOpen(false)
              }}
            >
              <span className={styles.sideItemTitle}>{s.title || t('untitledChat')}</span>
            </button>
          ))}
        </aside>
        {sideOpen ? <div className={styles.mask} onClick={() => setSideOpen(false)} /> : null}
        <main className={styles.main}>
          <div className={styles.notice}>
            <span className={styles.noticeIcon} aria-hidden="true">
              <svg width={14} height={14} viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="8" r="6.4" stroke="currentColor" strokeWidth="1.3" />
                <path
                  d="M8 7.2v3.4"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
                <circle cx="8" cy="5.1" r="0.85" fill="currentColor" />
              </svg>
            </span>
            {t('shareNotice')}
          </div>
          <div className={styles.messages}>
            <div className={styles.column}>
              {(activeSession.messages || []).map((m) => (
                <MessageBody key={m.id} message={m} />
              ))}
            </div>
          </div>
          <div className={styles.inputDock}>
            <div className={styles.importBox}>
              <textarea
                className={styles.importInput}
                rows={2}
                value={draft}
                placeholder={t('shareImportPlaceholder')}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void handleImport()
                  }
                }}
              />
              <div className={styles.importActions}>
                <div className={styles.fakeChips}>
                  <span className={styles.fakeChip}>{t('thinkingSwitch')}</span>
                  <span className={styles.fakeChip}>{t('search')}</span>
                </div>
                <button
                  type="button"
                  className={styles.importButton}
                  disabled={importing}
                  onClick={() => void handleImport()}
                >
                  {t('shareImportAndContinue')}
                </button>
              </div>
            </div>
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        </main>
      </div>
    </div>
  )
}
