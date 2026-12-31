import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setProvider, useSettings, type ProviderConfig } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import styles from './Settings.module.css'

const TEMPLATES: {
  id: string
  name: string
  protocol: 'anthropic' | 'openai'
  baseUrl: string
  defaultModel: string
}[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'anthropic',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-5',
  },
  {
    id: 'openai-compatible',
    name: '自定义 OpenAI 兼容',
    protocol: 'openai',
    baseUrl: 'https://api.example.com/v1',
    defaultModel: '',
  },
  {
    id: 'anthropic-compatible',
    name: '自定义 Anthropic 兼容',
    protocol: 'anthropic',
    baseUrl: 'https://api.example.com',
    defaultModel: '',
  },
]

export const ProviderSettings = () => {
  const t = useTranslate()
  const [draft, setDraft] = useState<ProviderConfig>(() => ({
    ...useSettings.getState().provider,
  }))
  const [saved, setSaved] = useState(false)

  const selectTemplate = (id: string) => {
    const tpl = TEMPLATES.find((item) => item.id === id)
    if (!tpl) {
      return
    }
    setDraft({
      template: tpl.id,
      protocol: tpl.protocol,
      baseUrl: tpl.baseUrl,
      model: tpl.defaultModel,
    })
    setSaved(false)
  }

  const save = () => {
    if (!draft.baseUrl.trim()) {
      return
    }
    setProvider({
      ...draft,
      baseUrl: draft.baseUrl.trim().replace(/\/+$/, ''),
      model: draft.model.trim(),
    })
    setSaved(true)
  }

  return (
    <div className={styles.providerPanel}>
      <div className={styles.field}>
        <label className={styles.fieldLabel}>{t('providerTemplate')}</label>
        <Select
          ariaLabel={t('providerTemplate')}
          value={draft.template}
          options={TEMPLATES.map((item) => ({ value: item.id, label: item.name }))}
          onChange={selectTemplate}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.fieldLabel}>{t('providerProtocol')}</label>
        <Select
          ariaLabel={t('providerProtocol')}
          value={draft.protocol}
          options={[
            { value: 'anthropic', label: 'Anthropic Messages' },
            { value: 'openai', label: 'OpenAI Chat Completions' },
          ]}
          onChange={(value) => {
            setDraft({ ...draft, protocol: value as ProviderConfig['protocol'] })
            setSaved(false)
          }}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.fieldLabel}>{t('providerBaseUrl')}</label>
        <input
          className={styles.fieldInput}
          value={draft.baseUrl}
          spellCheck={false}
          onChange={(event) => {
            setDraft({ ...draft, baseUrl: event.target.value })
            setSaved(false)
          }}
        />
      </div>
      <div className={styles.field}>
        <label className={styles.fieldLabel}>{t('providerModel')}</label>
        <input
          className={styles.fieldInput}
          value={draft.model}
          placeholder="deepseek-flash"
          spellCheck={false}
          onChange={(event) => {
            setDraft({ ...draft, model: event.target.value })
            setSaved(false)
          }}
        />
      </div>
      <div className={styles.fieldHint}>{t('providerCustomHint')}</div>
      <div className={styles.panelActions}>
        <Button variant="primary" size="m" disabled={!draft.baseUrl.trim()} onClick={save}>
          {t('providerSave')}
        </Button>
        {saved ? <div className={styles.fieldHint}>{t('providerSaved')}</div> : null}
      </div>
    </div>
  )
}
