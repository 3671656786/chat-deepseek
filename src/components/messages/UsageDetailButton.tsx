import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { MessageUsage } from '../../services/api/types.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import styles from './AssistantMessage.module.css'

// 与官方价格一致的展示单价（元 / 百万 tokens）
const PRICE_CACHE_HIT = 0.02
const PRICE_CACHE_MISS = 1
const PRICE_OUTPUT = 4
const CONTEXT_LIMIT = 128000

const money = (tokens: number, price: number) =>
  ((tokens * price) / 1_000_000).toFixed(6).replace(/0+$/, '').replace(/\.$/, '') || '0'

/** 本轮 token 用量与消耗额度明细（截图中的「本轮消耗额度」） */
export const UsageDetailButton = ({ usage }: { usage: MessageUsage }) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const hit = usage.cache_read_input_tokens || 0
  const miss = usage.input_tokens || 0
  const output = usage.output_tokens || 0
  const total = hit + miss + output
  if (total <= 0) {
    return null
  }
  const contextPercent = Math.min(100, Math.round(((hit + miss) / CONTEXT_LIMIT) * 100))

  const rows = [
    { label: t('usageCacheHit'), price: PRICE_CACHE_HIT, tokens: hit },
    { label: t('usageCacheMiss'), price: PRICE_CACHE_MISS, tokens: miss },
    { label: t('usageOutput'), price: PRICE_OUTPUT, tokens: output },
  ]

  return (
    <>
      <IconButton
        icon={<span className={styles.usageIcon}>¥</span>}
        tooltip={t('usageDetail')}
        tooltipPlacement="bottom"
        onClick={() => setOpen(true)}
      />
      {open ? (
        <Modal
          title={t('usageDetailTitle')}
          closable
          onClose={() => setOpen(false)}
          className={styles.usageModal}
        >
          <div className={styles.usageHeader}>
            <span>{t('usageRoundCost')}</span>
            <strong>{t('usageFree')}</strong>
          </div>
          <div className={styles.usageHint}>{t('usagePriceNote')}</div>
          {rows.map((row) => (
            <div key={row.label} className={styles.usageGroup}>
              <div className={styles.usageGroupTitle}>{row.label}</div>
              <div className={styles.usageRow}><span>{t('usageUnitPrice')}</span><span>{row.price} {t('usageUnit')}</span></div>
              <div className={styles.usageRow}><span>{t('usageTokens')}</span><span>{row.tokens.toLocaleString()} tokens</span></div>
              <div className={styles.usageRow}><span>{t('usageAmount')}</span><span>{money(row.tokens, row.price)} {t('usageCurrency')}</span></div>
            </div>
          ))}
          <div className={styles.usageFooter}>{t('usageContextUsed', { percent: contextPercent })}</div>
        </Modal>
      ) : null}
    </>
  )
}
