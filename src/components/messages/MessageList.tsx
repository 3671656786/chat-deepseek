import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const isMobile = useIsMobile()
  const t = useTranslate()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const [footerHeight, setFooterHeight] = useState(0)
  const messages = getVisibleMessages(session)
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  // 对话轮次导航（仿官方）：每一轮用户提问一条目，右边缘刻度尺 + 悬停展开
  const rounds = useMemo(() => messages.filter((m) => m.role === 'user'), [messages])
  const roundNodesRef = useRef<HTMLElement[]>([])
  const [activeRound, setActiveRound] = useState(-1)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const outlineVisible = !isMobile && rounds.length >= 2
  const [showJumpToBottom, setShowJumpToBottom] = useState(false)
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])
  const jumpToBottom = useCallback(() => {
    stickyRef.current = true
    setShowJumpToBottom(false)
    const el = scrollRef.current
    if (!el) {
      return
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      el.scrollTop = el.scrollHeight
    } else {
      try {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      } catch {
        el.scrollTop = el.scrollHeight
      }
    }
    scrollTopRef.current = el.scrollTop
  }, [])

  // 输入框高度会随多行文本、附件与移动端键盘变化，回到底部按钮跟随其上方定位
  useLayoutEffect(() => {
    const host = wrapperRef.current
    if (!host) {
      setFooterHeight(0)
      return
    }
    const footer = host.querySelector<HTMLElement>('[data-session-footer]')
    if (!footer) {
      setFooterHeight(0)
      return
    }
    const update = () => setFooterHeight(footer.getBoundingClientRect().height)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(footer)
    return () => observer.disconnect()
  }, [isMobile, session.id])

  // 当前阅读位置所在轮次：视口顶部线以上最近的用户提问
  const updateActiveRound = useCallback(() => {
    const scroll = scrollRef.current
    const nodes = roundNodesRef.current
    if (!scroll || nodes.length === 0) {
      setActiveRound(-1)
      return
    }
    const line = scroll.getBoundingClientRect().top + 120
    let active = -1
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i].getBoundingClientRect().top <= line) {
        active = i
      }
    }
    setActiveRound(active)
  }, [])

  // 消息渲染后收集各轮提问元素，用于刻度尺高亮与点击跳转
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      roundNodesRef.current = rounds.flatMap((message) => {
        const el = scrollRef.current?.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(message.id)}"]`
        )
        return el && el.offsetParent !== null ? [el] : []
      })
      updateActiveRound()
    })
    return () => cancelAnimationFrame(frame)
  }, [rounds, session.id, lastMessageId, updateActiveRound])

  const jumpToRound = useCallback((index: number) => {
    const el = roundNodesRef.current[index]
    const scroll = scrollRef.current
    if (!el || !scroll) {
      return
    }
    stickyRef.current = false
    const top =
      el.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - 16
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      scroll.scrollTop = top
    } else {
      try {
        scroll.scrollTo({ top, behavior: 'smooth' })
      } catch {
        scroll.scrollTop = top
      }
    }
    scrollTopRef.current = scroll.scrollTop
  }, [])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    let frame = 0
    const observer = new ResizeObserver(() => {
      if (frame) {
        return
      }
      frame = requestAnimationFrame(() => {
        frame = 0
        scrollToBottom()
      })
    })
    observer.observe(content)
    observer.observe(scroll)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [isMobile, scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
        setShowJumpToBottom(
          scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight >= STICKY_THRESHOLD
        )
      }
      restoreScrollRef.current = null
      return
    }
    stickyRef.current = true
    setShowJumpToBottom(false)
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  // 跨移动端断点时切换滚动层，并保持输入框及当前阅读位置。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (nearBottom) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      scrollTopRef.current = el.scrollTop
      setShowJumpToBottom(!stickyRef.current)
      updateActiveRound()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [isMobile, scrollToBottom, streaming, updateActiveRound])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div ref={wrapperRef} className={styles.wrapper}>
        <div ref={isMobile ? undefined : scrollRef} className={styles.container}>
        <div ref={isMobile ? scrollRef : undefined} className={styles.scroll}>
          <div ref={contentRef} className={styles.column}>
            {messages.map((message, index) =>
              message.role === 'user' ? (
                <UserMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  retryUploadId={uploadRetryId}
                  isFirst={index === 0}
                  isLast={index === lastIndex || index === lastIndex - 1}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              ) : (
                <AssistantMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  isLast={index === lastIndex}
                  streaming={streaming && index === lastIndex}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              )
            )}
          </div>
        </div>
          {footer}
        </div>
        {outlineVisible ? (
          <div
            className={styles.roundOutline}
            onMouseEnter={() => setOutlineOpen(true)}
            onMouseLeave={() => setOutlineOpen(false)}
          >
            {outlineOpen ? (
              <div className={styles.roundCard} role="navigation" aria-label={t('replyOutline')}>
                {rounds.map((message, index) => (
                  <button
                    key={message.id}
                    type="button"
                    className={clsx(
                      styles.roundItem,
                      index === activeRound && styles.roundItemActive
                    )}
                    title={typeof message.content === 'string' ? message.content : ''}
                    onClick={() => jumpToRound(index)}
                  >
                    <span className={styles.roundText}>
                      {typeof message.content === 'string' ? message.content : ''}
                    </span>
                    <span className={styles.roundDash} />
                  </button>
                ))}
              </div>
            ) : (
              <div className={styles.roundRuler} aria-hidden="true">
                {rounds.map((message, index) => (
                  <span
                    key={message.id}
                    className={clsx(
                      styles.roundTick,
                      index === activeRound && styles.roundTickActive
                    )}
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}
        {showJumpToBottom ? (
          <button
            type="button"
            className={styles.jumpToBottom}
            style={footerHeight > 0 ? { bottom: footerHeight + 12 } : undefined}
            aria-label={t('scrollToBottom')}
            title={t('scrollToBottom')}
            onClick={jumpToBottom}
          >
            <svg width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.5 6 8 10.5 12.5 6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : null}
      </div>
    </ScrollToBottomContext.Provider>
  )
}
