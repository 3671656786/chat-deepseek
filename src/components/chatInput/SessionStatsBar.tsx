import { useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import type { Session } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { IconCloseOutline16 } from '../base/icons.js'
import styles from './SessionStatsBar.module.css'

const CONTEXT_LIMIT = 128000

const compact = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K` : String(Math.round(n))

const computeStats = (session: Session) => {
  const messages = getVisibleMessages(session)
  let rounds = 0
  let steps = 0
  let input = 0
  let cacheRead = 0
  let output = 0
  let modelMs = 0
  let ttftMs = 0
  let ttftCount = 0

  for (const m of messages) {
    if (m.role === 'user') {
      rounds += 1
      continue
    }
    steps += 1
    const u = m.usage
    if (u) {
      input += u.input_tokens || 0
      cacheRead += u.cache_read_input_tokens || 0
      output += u.output_tokens || 0
    }
    for (const b of m.blocks || []) {
      if (b.type === 'thinking') {
        if (b.startedAt && b.endedAt) {
          modelMs += b.endedAt - b.startedAt
        }
        if (b.endedAt) {
          ttftMs += b.endedAt - m.createdAt
          ttftCount += 1
        }
      }
    }
  }
  const total = input + cacheRead + output
  const cacheHit = input + cacheRead > 0 ? (cacheRead / (input + cacheRead)) * 100 : 0
  const tps = modelMs > 0 ? (output / modelMs) * 1000 : 0
  const contextPercent = Math.min(100, (total / CONTEXT_LIMIT) * 100)
  return {
    rounds,
    steps,
    input,
    cacheRead,
    output,
    total,
    cacheHit,
    modelTime: modelMs / 1000,
    ttft: ttftCount > 0 ? ttftMs / ttftCount / 1000 : 0,
    tps,
    contextPercent,
  }
}

/** 底部会话统计条与「会话统计 / Token 用量」浮层（仿官方） */
export const SessionStatsBar = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [panel, setPanel] = useState<'stats' | 'tokens' | null>(null)
  const s = useMemo(() => computeStats(session), [session])

  const toggle = (next: 'stats' | 'tokens') => setPanel((prev) => (prev === next ? null : next))

  return (
    <div className={styles.wrap}>
      <div className={styles.bar}>
        <button type="button" className={styles.item} onClick={() => toggle('stats')}>
          <span className={styles.icon}>◷</span>
          <span>{t('statRoundsSteps', { rounds: s.rounds, steps: s.steps })}</span>
          {s.tps > 0 ? <span className={styles.muted}>· {Math.round(s.tps)} tok/s</span> : null}
        </button>
        <span className={styles.sep}>|</span>
        <button type="button" className={styles.item} onClick={() => toggle('tokens')}>
          <span className={styles.icon}>▤</span>
          <span>{compact(s.total)} tok</span>
          {s.total > 0 ? <span className={styles.muted}>· {t('statCacheHit')} {Math.round(s.cacheHit)}%</span> : null}
        </button>
        <span className={styles.sep}>|</span>
        <span className={styles.percent}>{Math.round(s.contextPercent)}%</span>
      </div>
      {panel ? (
        <div className={styles.popover}>
          <div className={styles.header}>
            <span className={styles.title}>{t(panel === 'stats' ? 'sessionStats' : 'tokenUsage')}</span>
            <IconButton
              size="xs"
              icon={<IconCloseOutline16 />}
              aria-label={t('close')}
              onClick={() => setPanel(null)}
            />
          </div>
          <div className={styles.body}>
            {panel === 'stats' ? (
              <>
                <div className={styles.headline}>
                  <span>{t('sessionStats')}</span>
                  <strong>{t('statRoundsSteps', { rounds: s.rounds, steps: s.steps })}</strong>
                </div>
                <div className={styles.row}><span>{t('statModelTime')}</span><span>{s.modelTime.toFixed(1)}s</span></div>
                <div className={styles.row}><span>{t('statTtft')}</span><span>{s.ttft.toFixed(1)}s</span></div>
                <div className={styles.row}><span>{t('statTps')}</span><span>{Math.round(s.tps)} tok/s</span></div>
              </>
            ) : (
              <>
                <div className={styles.headline}>
                  <span>{t('tokenUsage')}</span>
                  <strong>{s.total.toLocaleString()} tok</strong>
                </div>
                <div className={styles.row}><span>{t('statCacheHit')}</span><span>{Math.round(s.cacheHit)}%</span></div>
                <div className={styles.row}><span>{t('statUncachedInput')}</span><span>{s.input.toLocaleString()} tok</span></div>
                <div className={styles.row}><span>{t('statCacheRead')}</span><span>{s.cacheRead.toLocaleString()} tok</span></div>
                <div className={styles.row}><span>{t('statOutput')}</span><span>{s.output.toLocaleString()} tok</span></div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
