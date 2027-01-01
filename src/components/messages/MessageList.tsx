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
/** 回答目录：最多收录的标题数，超过时截断 */
const OUTLINE_LIMIT = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

type OutlineItem = { key: string; text: string; level: number }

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
  // 最后一条助手回答：目录卡片只展示它的 h2/h3 小节
  let lastAssistantId: string | null = null
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'assistant') {
      lastAssistantId = messages[i].id
      break
    }
  }
  const [outline, setOutline] = useState<OutlineItem[]>([])
  const outlineNodesRef = useRef<HTMLElement[]>([])
  const [activeOutline, setActiveOutline] = useState(-1)
  const outlineVisible = !isMobile && outline.length >= 2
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

  // 回答目录：从最后一条助手回答的 h2/h3 收集小节，流式期间定时刷新
  const updateActiveOutline = useCallback(() => {
    const scroll = scrollRef.current
    const nodes = outlineNodesRef.current
    if (!scroll || nodes.length === 0) {
      setActiveOutline(-1)
      return
    }
    const line = scroll.getBoundingClientRect().top + 120
    let active = -1
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i].getBoundingClientRect().top <= line) {
        active = i
      }
    }
    setActiveOutline(active)
  }, [])

  useEffect(() => {
    let cancelled = false
    const collect = () => {
      if (cancelled) {
        return
      }
      const scroll = scrollRef.current
      if (!scroll || !lastAssistantId) {
        outlineNodesRef.current = []
        setOutline([])
        setActiveOutline(-1)
        return
      }
      const scope = CSS.escape(lastAssistantId)
      const scopeSel = `[data-message-id="${scope}"]`
      let nodes: HTMLElement[] = [
        ...scroll.querySelectorAll<HTMLElement>(`${scopeSel} h2, ${scopeSel} h3`),
      ].filter((el) => el.offsetParent !== null && el.textContent?.trim())
      // 回答没有小节标题时，退化为顶层列表项（如编号清单）作为目录
      if (nodes.length < 2) {
        const roots = [
          ...scroll.querySelectorAll<HTMLElement>(`${scopeSel} .ds-markdown`),
        ].sort((a, b) => (b.textContent?.length ?? 0) - (a.textContent?.length ?? 0))
        const root = roots[0]
        const items = root
          ? [
              ...root.querySelectorAll<HTMLElement>(':scope > ol > li, :scope > ul > li'),
            ].filter((el) => el.offsetParent !== null)
          : []
        if (items.length >= 2 && items.length <= 40) {
          nodes = items
        }
      }
      outlineNodesRef.current = nodes
      setOutline(
        nodes.slice(0, OUTLINE_LIMIT).map((el, index) => {
          const isHeading = /^H[1-6]$/.test(el.tagName)
          const raw = isHeading
            ? (el.textContent ?? '')
            : (el.querySelector('strong')?.textContent ?? el.textContent ?? '')
          return {
            key: `${lastAssistantId}:${index}`,
            text: raw.trim().slice(0, 120),
            level: el.tagName === 'H3' ? 3 : 2,
          }
        })
      )
      updateActiveOutline()
    }
    collect()
    if (streaming) {
      const timer = setInterval(collect, 800)
      return () => {
        cancelled = true
        clearInterval(timer)
      }
    }
    // 非流式时等最终渲染完成后再收集一次
    const frame = requestAnimationFrame(collect)
    const timer = setTimeout(collect, 300)
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [lastAssistantId, streaming, session.id, updateActiveOutline])

  const jumpToOutline = useCallback((index: number) => {
    const el = outlineNodesRef.current[index]
    const scroll = scrollRef.current
    if (!el || !scroll) {
      return
    }
    stickyRef.current = false
    const top = el.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop - 12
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
      updateActiveOutline()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [isMobile, scrollToBottom, streaming, updateActiveOutline])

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
          <div className={styles.replyOutline} role="navigation" aria-label={t('replyOutline')}>
            {outline.map((item, index) => (
              <button
                key={item.key}
                type="button"
                className={
                  clsx(
                    styles.outlineItem,
                    item.level === 3 && styles.outlineItemNested,
                    index === activeOutline && styles.outlineItemActive
                  )
                }
                title={item.text}
                onClick={() => jumpToOutline(index)}
              >
                <span className={styles.outlineText}>{item.text}</span>
              </button>
            ))}
          </div>
        ) : null}
        {showJumpToBottom ? (
          <button
            type="button"
            className={clsx(styles.jumpToBottom, outlineVisible && styles.jumpWithOutline)}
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
