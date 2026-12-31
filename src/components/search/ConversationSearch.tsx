import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { selectSession, useChatStore } from '../../services/chat/store.js'
import { IconCloseOutline16, IconSearchOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { closeMobileSider } from '../sider/mobileSiderState.js'
import { useIsMobile } from '../../app/viewport.js'
import { useConversationSearch } from './conversationSearchState.js'
import styles from './ConversationSearch.module.css'

/** 仿官方左上角的「搜索历史对话」浮层：最近会话列表 + 关键词过滤 + 键盘导航 */
export const ConversationSearch = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const open = useConversationSearch((state) => state.open)
  const anchor = useConversationSearch((state) => state.anchor)
  const closeSearch = useConversationSearch((state) => state.closeSearch)
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const items = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return [...sessions]
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .filter((s) => !keyword || (s.title || '').toLowerCase().includes(keyword))
      .slice(0, 40)
  }, [sessions, query])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActiveIndex(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeSearch()
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActiveIndex((prev) => Math.min(items.length - 1, prev + 1))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActiveIndex((prev) => Math.max(0, prev - 1))
      } else if (event.key === 'Enter' && items[activeIndex]) {
        event.preventDefault()
        selectSession(items[activeIndex].id)
        closeMobileSider()
        closeSearch()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, items, activeIndex, closeSearch])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  if (!open) {
    return null
  }

  const style = isMobile || !anchor
    ? undefined
    : { top: anchor.top + 38, left: Math.max(12, Math.min(anchor.left, window.innerWidth - 332)) }

  return createPortal(
    <>
      <div className={styles.mask} onMouseDown={closeSearch} />
      <div
        className={styles.popover}
        style={style}
        role="dialog"
        aria-label={t('conversationSearch')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className={styles.searchRow}>
          <IconSearchOutline16 />
          <input
            ref={inputRef}
            className={styles.input}
            value={query}
            placeholder={t('conversationSearchPlaceholder')}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <IconButton
              size="xs"
              icon={<IconCloseOutline16 />}
              aria-label={t('close')}
              onClick={() => setQuery('')}
            />
          ) : null}
        </div>
        <div ref={listRef} className={styles.list}>
          {items.length === 0 ? (
            <div className={styles.empty}>{t('conversationSearchEmpty')}</div>
          ) : (
            items.map((item, index) => (
              <button
                key={item.id}
                type="button"
                data-index={index}
                className={`${styles.row} ${index === activeIndex || item.id === activeId ? styles.rowActive : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => {
                  selectSession(item.id)
                  closeMobileSider()
                  closeSearch()
                }}
              >
                <span className={styles.title}>{item.title || t('untitledChat')}</span>
                <span className={styles.dash}>—</span>
              </button>
            ))
          )}
        </div>
      </div>
    </>,
    document.body
  )
}
