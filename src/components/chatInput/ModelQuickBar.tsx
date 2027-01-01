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

/** 输入区上方的模型与推理等级快捷切换条（仿官方 deepseek-harness） */
export const ModelQuickBar = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const providers = useSettings((state) => state.providers)
  const activeProviderId = useSettings((state) => state.activeProviderId)
  const activeModel = useSettings((state) => state.activeModel)
  const reasoningEffort = useSettings((state) => state.reasoningEffort)
  const [menu, setMenu] = useState<'model' | 'effort' | null>(null)
  const [query, setQuery] = useState('')
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null)

  const entries = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return providers.flatMap((p) => {
      const matched = p.models.filter((m) => !keyword || m.toLowerCase().includes(keyword) || p.name.toLowerCase().includes(keyword))
      return matched.map((model, index) => ({ provider: p, model, firstInGroup: index === 0 }))
    })
  }, [providers, query])

  useEffect(() => {
    if (!menu) {
      return
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu(null)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menu])

  const toggleMenu = (kind: 'model' | 'effort', event: React.MouseEvent<HTMLButtonElement>) => {
    if (menu === kind) {
      setMenu(null)
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    setAnchor({ top: rect.top, left: rect.left })
    setQuery('')
    setMenu(kind)
  }

  const badge = activeModel.match(/1214/)
    ? <span className={styles.badge}>1214</span>
    : null
  const label = activeModel.replace(/-?1214/, '')

  const popoverStyle = isMobile || !anchor
    ? undefined
    : {
        bottom: Math.max(12, window.innerHeight - anchor.top + 6),
        left: Math.max(12, Math.min(anchor.left, window.innerWidth - 304)),
      }

  return (
    <>
      <div className={styles.bar}>
        <button type="button" className={styles.chip} onClick={(e) => toggleMenu('model', e)}>
          <span className={styles.chipLabel}>{t('quickModel')}</span>
          <span className={styles.chipValue}>{label || activeModel}</span>
          {badge}
          <span className={styles.chevron}>›</span>
        </button>
        <button type="button" className={styles.chip} onClick={(e) => toggleMenu('effort', e)}>
          <span className={styles.chipLabel}>{t('reasoningEffort')}</span>
          <span className={styles.chipValue}>{t(`effort${reasoningEffort[0].toUpperCase()}${reasoningEffort.slice(1)}` as 'effortLow' | 'effortHigh' | 'effortMax')}</span>
          <span className={styles.chevron}>›</span>
        </button>
      </div>
      {menu
        ? createPortal(
            <>
              <div className={styles.mask} onMouseDown={() => setMenu(null)} />
              <div className={styles.popover} style={popoverStyle} onMouseDown={(e) => e.stopPropagation()}>
                {menu === 'model' ? (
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
                          const selected = provider.id === activeProviderId && model === activeModel
                          return (
                            <button
                              key={`${provider.id}:${model}`}
                              type="button"
                              className={`${styles.row} ${selected ? styles.rowActive : ''}`}
                              onClick={() => {
                                setActiveModel(provider.id, model)
                                setMenu(null)
                              }}
                            >
                              {firstInGroup ? <span className={styles.groupLabel}>{provider.name}</span> : null}
                              <span className={styles.rowModel}>{model}</span>
                              {selected ? <span className={styles.check}>✓</span> : null}
                            </button>
                          )
                        })
                      )}
                    </div>
                  </>
                ) : (
                  <div className={styles.list}>
                    {EFFORTS.map((effort) => (
                      <button
                        key={effort}
                        type="button"
                        className={`${styles.row} ${effort === reasoningEffort ? styles.rowActive : ''}`}
                        onClick={() => {
                          setReasoningEffort(effort)
                          setMenu(null)
                        }}
                      >
                        <span className={styles.rowModel}>
                          {t(`effort${effort[0].toUpperCase()}${effort.slice(1)}` as 'effortLow' | 'effortHigh' | 'effortMax')}
                        </span>
                        {effort === reasoningEffort ? <span className={styles.check}>✓</span> : null}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>,
            document.body
          )
        : null}
    </>
  )
}
