import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import {
  setActiveModel,
  setReasoningEffort,
  useSettings,
  type ReasoningEffort,
} from '../../services/settings.js'
import styles from './ModelQuickBar.module.css'

const EFFORTS: ReasoningEffort[] = ['low', 'high', 'max']

/** 官方模型版本展示名（请求仍发送真实 API model ID） */
const MODEL_LABELS: Record<string, { label: string; badge?: string }> = {
  'deepseek-flash': { label: 'DeepSeek-V4.1-Flash', badge: '1214' },
  'deepseek-v4-pro': { label: 'DeepSeek-V4-Pro', badge: '0813' },
}
const modelDisplay = (id: string) => MODEL_LABELS[id] || { label: id }

const effortLabel = (effort: ReasoningEffort) =>
  `effort${effort[0].toUpperCase()}${effort.slice(1)}` as 'effortLow' | 'effortHigh' | 'effortMax'

/** 内嵌在对话框中的模型与推理等级选择器（新对话与已有对话共用） */
export const ModelPickerChip = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const providers = useSettings((state) => state.providers)
  const activeProviderId = useSettings((state) => state.activeProviderId)
  const activeModel = useSettings((state) => state.activeModel)
  const reasoningEffort = useSettings((state) => state.reasoningEffort)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [showEfforts, setShowEfforts] = useState(false)
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null)

  const entries = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return providers.flatMap((p) => {
      const matched = p.models.filter(
        (m) =>
          !keyword ||
          m.toLowerCase().includes(keyword) ||
          modelDisplay(m).label.toLowerCase().includes(keyword) ||
          p.name.toLowerCase().includes(keyword)
      )
      return matched.map((model, index) => ({ provider: p, model, firstInGroup: index === 0 }))
    })
  }, [providers, query])

  useEffect(() => {
    if (!open) {
      return
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const display = modelDisplay(activeModel)
  const shortLabels: Record<string, string> = {
    'deepseek-flash': 'V4.1-Flash',
    'deepseek-v4-pro': 'V4-Pro',
  }
  const chipLabel = isMobile ? (shortLabels[activeModel] || display.label) : display.label

  const popoverStyle = isMobile || !anchor
    ? undefined
    : {
        bottom: Math.max(12, window.innerHeight - anchor.top + 6),
        left: Math.max(12, Math.min(anchor.left, window.innerWidth - 304)),
      }

  return (
    <>
      <button
        type="button"
        className={styles.chip}
        aria-label={t('quickModel')}
        onClick={(event) => {
          if (open) {
            setOpen(false)
            return
          }
          const rect = event.currentTarget.getBoundingClientRect()
          setAnchor({ top: rect.top, left: rect.left })
          setQuery('')
          setShowEfforts(false)
          setOpen(true)
        }}
      >
        <span className={styles.chipValue}>{chipLabel}</span>
        {display.badge ? <span className={styles.badge}>{display.badge}</span> : null}
        <span className={styles.chevron}>›</span>
      </button>
      {open
        ? createPortal(
            <>
              <div className={styles.mask} onMouseDown={() => setOpen(false)} />
              <div className={styles.popover} style={popoverStyle} onMouseDown={(e) => e.stopPropagation()}>
                {showEfforts ? (
                  <div className={styles.list}>
                    <button type="button" className={styles.backRow} onClick={() => setShowEfforts(false)}>
                      ‹ {t('reasoningEffort')}
                    </button>
                    {EFFORTS.map((effort) => (
                      <button
                        key={effort}
                        type="button"
                        className={`${styles.row} ${effort === reasoningEffort ? styles.rowActive : ''}`}
                        onClick={() => {
                          setReasoningEffort(effort)
                          setShowEfforts(false)
                          setOpen(false)
                        }}
                      >
                        <span className={styles.rowModel}>{t(effortLabel(effort))}</span>
                        {effort === reasoningEffort ? <span className={styles.check}>✓</span> : null}
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className={styles.searchRow}>
                      <input
                        className={styles.searchInput}
                        value={query}
                        placeholder={t('searchModelPlaceholder')}
                        onChange={(e) => setQuery(e.target.value)}
                        autoFocus
                      />
                    </div>
                    <div className={styles.list}>
                      {entries.length === 0 ? (
                        <div className={styles.empty}>{t('conversationSearchEmpty')}</div>
                      ) : (
                        entries.map(({ provider, model, firstInGroup }) => {
                          const info = modelDisplay(model)
                          const selected = provider.id === activeProviderId && model === activeModel
                          return (
                            <button
                              key={`${provider.id}:${model}`}
                              type="button"
                              className={`${styles.row} ${selected ? styles.rowActive : ''}`}
                              onClick={() => {
                                setActiveModel(provider.id, model)
                                setOpen(false)
                              }}
                            >
                              {firstInGroup ? <span className={styles.groupLabel}>{provider.name}</span> : null}
                              <span className={styles.rowModel}>
                                {info.label}
                                {info.badge ? <span className={styles.badge}>{info.badge}</span> : null}
                              </span>
                              {selected ? <span className={styles.check}>✓</span> : null}
                            </button>
                          )
                        })
                      )}
                    </div>
                    <button type="button" className={styles.effortRow} onClick={() => setShowEfforts(true)}>
                      <span>{t('reasoningEffort')}</span>
                      <span className={styles.effortValue}>{t(effortLabel(reasoningEffort))} ›</span>
                    </button>
                  </>
                )}
              </div>
            </>,
            document.body
          )
        : null}
    </>
  )
}
