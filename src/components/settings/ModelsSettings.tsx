import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  setProviders,
  useSettings,
  type ModelProvider,
} from '../../services/settings.js'
import { flushCloudConfigSave } from '../../services/accountSession.js'
import { fetchProviderModels, type DiscoveredModel } from '../../services/providerModels.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './Settings.module.css'

/** 内置第三方模型提供商目录（仿 deepseek-harness） */
const CATALOG: { id: string; name: string; protocol: 'anthropic' | 'openai'; baseUrl: string; models: string[] }[] = [
  { id: 'deepseek', name: 'deepseek', protocol: 'anthropic', baseUrl: 'https://api.deepseek.com', models: ['deepseek-flash', 'deepseek-v4-pro'] },
  { id: 'openai', name: 'openai', protocol: 'openai', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o-mini', 'gpt-4o'] },
  { id: 'anthropic', name: 'anthropic', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', models: ['claude-sonnet-4-5'] },
  { id: 'amazon-bedrock', name: 'amazon-bedrock', protocol: 'anthropic', baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com', models: [] },
  { id: 'ant-ling', name: 'ant-ling', protocol: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: [] },
  { id: 'azure', name: 'azure', protocol: 'openai', baseUrl: 'https://YOUR_RESOURCE.openai.azure.com/openai/deployments/DEPLOYMENT', models: [] },
  { id: 'baseten', name: 'baseten', protocol: 'openai', baseUrl: 'https://api.baseten.co/v1', models: [] },
  { id: 'cerebras', name: 'cerebras', protocol: 'openai', baseUrl: 'https://api.cerebras.ai/v1', models: [] },
  { id: 'cloudflare-ai-gateway', name: 'cloudflare-ai-gateway', protocol: 'openai', baseUrl: 'https://gateway.ai.cloudflare.com/v1', models: [] },
  { id: 'cloudflare-workers-ai', name: 'cloudflare-workers-ai', protocol: 'openai', baseUrl: 'https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1', models: [] },
  { id: 'fireworks', name: 'fireworks', protocol: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1', models: [] },
  { id: 'github-copilot', name: 'github-copilot', protocol: 'openai', baseUrl: 'https://api.githubcopilot.com', models: [] },
  { id: 'google', name: 'google', protocol: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', models: [] },
  { id: 'google-vertex', name: 'google-vertex', protocol: 'openai', baseUrl: 'https://LOCATION-aiplatform.googleapis.com/v1/projects/PROJECT/locations/LOCATION/publishers/google/models', models: [] },
  { id: 'groq', name: 'groq', protocol: 'openai', baseUrl: 'https://api.groq.com/openai/v1', models: [] },
  { id: 'huggingface', name: 'huggingface', protocol: 'openai', baseUrl: 'https://router.huggingface.co/v1', models: [] },
  { id: 'kimi-coding', name: 'kimi-coding', protocol: 'anthropic', baseUrl: 'https://api.moonshot.cn/anthropic', models: [] },
  { id: 'meta', name: 'meta', protocol: 'openai', baseUrl: 'https://api.llama.com/compat/v1', models: [] },
  { id: 'minimax', name: 'minimax', protocol: 'openai', baseUrl: 'https://api.minimax.io/v1', models: [] },
  { id: 'minimax-cn', name: 'minimax-cn', protocol: 'openai', baseUrl: 'https://api.minimax.chat/v1', models: [] },
  { id: 'mistral', name: 'mistral', protocol: 'openai', baseUrl: 'https://api.mistral.ai/v1', models: [] },
]

const CATALOG_MAP = new Map(CATALOG.map((c) => [c.id, c]))

type Draft = {
  id: string
  name: string
  protocol: 'anthropic' | 'openai'
  baseUrl: string
  apiKey: string
  models: string[]
  modelInput: string
}

const emptyDraft = (): Draft => ({
  id: '',
  name: '',
  protocol: 'openai',
  baseUrl: '',
  apiKey: '',
  models: [],
  modelInput: '',
})

/** 模型管理：第三方模型提供商目录 + 自定义模型 API，支持编辑、删除与快捷切换 */
export const ModelsSettings = () => {
  const t = useTranslate()
  const providers = useSettings((state) => state.providers)
  const activeProviderId = useSettings((state) => state.activeProviderId)
  const activeModel = useSettings((state) => state.activeModel)
  const [tab, setTab] = useState<'catalog' | 'custom'>('catalog')
  const [catalogId, setCatalogId] = useState('openai')
  const [draft, setDraft] = useState<Draft>(() => {
    const c = CATALOG_MAP.get('openai')
    const existing = providers.find((p) => p.id === 'openai')
    return c ? {
      id: 'openai',
      name: existing?.name || c.name,
      protocol: existing?.protocol || c.protocol,
      baseUrl: existing?.baseUrl || c.baseUrl,
      apiKey: existing?.apiKey || '',
      models: existing?.models?.length ? existing.models : c.models,
      modelInput: '',
    } : emptyDraft()
  })
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fetchingModels, setFetchingModels] = useState(false)
  const [fetchError, setFetchError] = useState('')
  const [candidates, setCandidates] = useState<DiscoveredModel[] | null>(null)
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set())
  const [candidateQuery, setCandidateQuery] = useState('')

  const closePicker = () => {
    setCandidates(null)
    setFlipped(new Set())
    setCandidateQuery('')
  }

  // 修改地址 / 协议 / 密钥后，上一条获取失败提示不再适用
  useEffect(() => {
    setFetchError('')
  }, [draft.baseUrl, draft.protocol, draft.apiKey])

  const candidateIds = useMemo(() => new Set((candidates ?? []).map((c) => c.id)), [candidates])
  const pickedByDefault = (id: string) => draft.models.length === 0 || draft.models.includes(id)
  const isPicked = (id: string) => pickedByDefault(id) !== flipped.has(id)
  const visibleCandidates = useMemo(() => {
    const query = candidateQuery.trim().toLowerCase()
    if (!candidates) {
      return []
    }
    if (!query) {
      return candidates
    }
    return candidates.filter(
      (c) => c.id.toLowerCase().includes(query) || c.name.toLowerCase().includes(query)
    )
  }, [candidates, candidateQuery])
  const nextModels = useMemo(() => {
    if (!candidates) {
      return draft.models
    }
    const picked = (id: string) => {
      const byDefault = draft.models.length === 0 || draft.models.includes(id)
      return byDefault !== flipped.has(id)
    }
    const kept = draft.models.filter((id) => !candidateIds.has(id) || picked(id))
    const keptSet = new Set(kept)
    const added = candidates
      .filter((c) => !keptSet.has(c.id) && picked(c.id))
      .map((c) => c.id)
    return [...kept, ...added]
  }, [candidates, candidateIds, draft.models, flipped])
  const allVisiblePicked = visibleCandidates.length > 0 &&
    visibleCandidates.every((c) => isPicked(c.id))

  const toggleCandidate = (id: string) => {
    setFlipped((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const toggleAllVisible = () => {
    const target = !allVisiblePicked
    setFlipped((prev) => {
      const next = new Set(prev)
      for (const candidate of visibleCandidates) {
        if (pickedByDefault(candidate.id) === target) {
          next.delete(candidate.id)
        } else {
          next.add(candidate.id)
        }
      }
      return next
    })
  }

  const handleFetchModels = async () => {
    if (fetchingModels) {
      return
    }
    const baseUrl = draft.baseUrl.trim()
    if (!baseUrl) {
      setFetchError(t('modelFetchNeedsBaseUrl'))
      return
    }
    setFetchingModels(true)
    setFetchError('')
    try {
      const providerId = draft.id.trim()
      const models = await fetchProviderModels({
        providerId: providerId || undefined,
        template: CATALOG_MAP.get(providerId)?.id,
        protocol: draft.protocol,
        baseUrl,
        apiKey: draft.apiKey.trim() || undefined,
      })
      if (models.length === 0) {
        setFetchError(t('modelFetchEmpty'))
        return
      }
      setFlipped(new Set())
      setCandidateQuery('')
      setCandidates(models)
    } catch (err) {
      setFetchError(
        t('modelFetchFailed', { message: err instanceof Error ? err.message : String(err) })
      )
    } finally {
      setFetchingModels(false)
    }
  }

  const adoptCandidates = () => {
    if (nextModels.length === 0) {
      return
    }
    setDraft((prev) => ({ ...prev, models: nextModels }))
    closePicker()
  }

  const selectCatalog = (id: string) => {
    setCatalogId(id)
    setFetchError('')
    closePicker()
    const c = CATALOG_MAP.get(id)
    if (!c) {
      return
    }
    const existing = providers.find((p) => p.id === id)
    setEditing(Boolean(existing))
    setDraft({
      id: id,
      name: existing?.name || c.name,
      protocol: existing?.protocol || c.protocol,
      baseUrl: existing?.baseUrl || c.baseUrl,
      apiKey: existing?.apiKey || '',
      models: existing?.models?.length ? existing.models : c.models,
      modelInput: '',
    })
    setError('')
  }

  const startEdit = (p: ModelProvider) => {
    setEditing(true)
    setTab('custom')
    setFetchError('')
    closePicker()
    setDraft({
      id: p.id,
      name: p.name,
      protocol: p.protocol,
      baseUrl: p.baseUrl,
      apiKey: p.apiKey,
      models: p.models,
      modelInput: '',
    })
    setError('')
  }

  const addModelRow = () => {
    const model = draft.modelInput.trim()
    if (!model) {
      return
    }
    setDraft((prev) => ({
      ...prev,
      models: Array.from(new Set([...prev.models, model])),
      modelInput: '',
    }))
  }

  const removeModel = (model: string) => {
    setDraft((prev) => ({ ...prev, models: prev.models.filter((m) => m !== model) }))
  }

  const save = async () => {
    if (saving) {
      return
    }
    const id = draft.id.trim() || catalogId
    const name = draft.name.trim() || id
    const baseUrl = draft.baseUrl.trim()
    const models = Array.from(new Set([...draft.models, draft.modelInput.trim()].filter(Boolean)))
    if (!baseUrl) {
      setError(t('modelBaseUrlRequired'))
      return
    }
    if (models.length === 0) {
      setError(t('modelListRequired'))
      return
    }
    const next: ModelProvider = {
      id,
      name,
      template: CATALOG_MAP.get(id)?.id || 'custom',
      protocol: draft.protocol,
      baseUrl,
      apiKey: draft.apiKey.trim(),
      models,
      builtin: CATALOG_MAP.has(id),
    }
    const idx = providers.findIndex((p) => p.id === id)
    const nextProviders = idx >= 0
      ? providers.map((p, i) => (i === idx ? next : p))
      : [...providers, next]
    const current = nextProviders.find((p) => p.id === activeProviderId) || nextProviders[0]
    const nextActiveModel = current.models.includes(activeModel)
      ? activeModel
      : (current.id === id ? models[0] : current.models[0] || models[0])
    setSaving(true)
    setError('')
    try {
      setProviders(nextProviders, current.id, nextActiveModel)
      const saved = await flushCloudConfigSave()
      if (!saved) {
        setError(t('providerSaveFailed'))
        return
      }
      closePicker()
      setFetchError('')
      setDraft(emptyDraft())
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  const removeProvider = (id: string) => {
    if (providers.length <= 1) {
      return
    }
    const nextProviders = providers.filter((p) => p.id !== id)
    const nextActiveId = activeProviderId === id ? nextProviders[0].id : activeProviderId
    const nextModel = activeProviderId === id
      ? nextProviders[0].models[0] || 'deepseek-flash'
      : activeModel
    setProviders(nextProviders, nextActiveId, nextModel)
    void flushCloudConfigSave()
  }

  return (
    <div className={styles.providerPanel}>
      <div className={styles.usageText}>{t('modelsIntro')}</div>
      {providers.map((p) => (
        <div key={p.id} className={styles.modelCard}>
          <div className={styles.modelCardInfo}>
            <span className={styles.modelCardName}>{p.name}</span>
            <span
              className={p.apiKey ? styles.modelCardDot : styles.modelCardDotMissing}
              title={p.apiKey ? t('credentialConfigured') : t('credentialMissing')}
            />
            <span className={styles.modelCardCount}>
              {p.models.length} {t('modelCount')} · {p.apiKey ? t('credentialConfigured') : t('credentialMissing')}
            </span>
          </div>
          <div className={styles.modelCardActions}>
            <Button variant="outlined" size="s" onClick={() => startEdit(p)}>
              {t('edit')}
            </Button>
            {providers.length > 1 ? (
              <Button variant="dangerOutlined" size="s" onClick={() => removeProvider(p.id)}>
                {t('delete')}
              </Button>
            ) : null}
          </div>
        </div>
      ))}

      <div className={styles.modelAddBox}>
        <div className={styles.modelTabs}>
          <button
            type="button"
            className={`${styles.modelTab} ${tab === 'catalog' ? styles.modelTabActive : ''}`}
            onClick={() => { setTab('catalog'); selectCatalog(catalogId) }}
          >
            {t('addCatalog')}
          </button>
          <button
            type="button"
            className={`${styles.modelTab} ${tab === 'custom' ? styles.modelTabActive : ''}`}
            onClick={() => {
              setTab('custom')
              setEditing(false)
              closePicker()
              setFetchError('')
              setDraft(emptyDraft())
              setError('')
            }}
          >
            {t('addCustom')}
          </button>
        </div>
        <div className={styles.modelForm}>
          <div className={styles.modelField}>
            <label className={styles.fieldLabel} htmlFor="model-provider-select">{t('provider')}</label>
            {tab === 'catalog' ? (
              <select
                id="model-provider-select"
                className={styles.fieldInput}
                value={catalogId}
                onChange={(e) => selectCatalog(e.target.value)}
                disabled={editing}
              >
                {CATALOG.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            ) : (
              <input
                className={styles.fieldInput}
                autoComplete="off"
                value={draft.id}
                placeholder="acme-gateway"
                onChange={(e) => setDraft({ ...draft, id: e.target.value })}
              />
            )}
          </div>
          <div className={styles.modelField}>
            <label className={styles.fieldLabel} htmlFor="model-display-name">{t('displayName')}</label>
            <input
              id="model-display-name"
              className={styles.fieldInput}
              autoComplete="off"
              value={draft.name}
              placeholder={t('displayName')}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <div className={styles.modelFieldRow}>
            <div className={styles.modelField}>
              <label className={styles.fieldLabel} htmlFor="model-protocol">{t('apiProtocol')}</label>
              <select
                id="model-protocol"
                className={styles.fieldInput}
                value={draft.protocol}
                onChange={(e) => setDraft({ ...draft, protocol: e.target.value as 'anthropic' | 'openai' })}
              >
                <option value="openai">OpenAI Chat Completions</option>
                <option value="anthropic">Anthropic Messages</option>
              </select>
            </div>
            <div className={styles.modelField}>
              <label className={styles.fieldLabel} htmlFor="model-base-url">{t('apiBaseUrl')}</label>
              <input
                id="model-base-url"
                className={styles.fieldInput}
                autoComplete="off"
                spellCheck={false}
                value={draft.baseUrl}
                placeholder="https://gateway.example/v1"
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
              />
            </div>
          </div>
          <div className={styles.modelField}>
            <label className={styles.fieldLabel} htmlFor="model-api-key">{t('keyInput')}</label>
            <input
              id="model-api-key"
              type="password"
              className={styles.fieldInput}
              autoComplete="new-password"
              value={draft.apiKey}
              placeholder={t('keyPlaceholder')}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
            />
          </div>
          <div className={styles.modelField}>
            <div className={styles.modelFieldHead}>
              <label className={styles.fieldLabel}>{t('models')}</label>
              <button
                type="button"
                className={styles.fetchModelsBtn}
                disabled={fetchingModels || !draft.baseUrl.trim()}
                title={!draft.baseUrl.trim() ? t('modelFetchNeedsBaseUrl') : undefined}
                onClick={() => void handleFetchModels()}
              >
                {fetchingModels ? t('modelFetching') : t('fetchModels')}
              </button>
            </div>
            <div className={styles.modelTags}>
              {draft.models.map((m) => (
                <button key={m} type="button" className={styles.modelTag} onClick={() => removeModel(m)}>
                  {m} ×
                </button>
              ))}
            </div>
            {fetchError ? <div className={styles.error} role="alert">{fetchError}</div> : null}
            <div className={styles.modelAddRow}>
              <input
                className={styles.fieldInput}
                autoComplete="off"
                value={draft.modelInput}
                placeholder="deepseek-flash"
                onChange={(e) => setDraft({ ...draft, modelInput: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addModelRow()
                  }
                }}
              />
              <Button variant="outlined" size="s" onClick={addModelRow}>
                {t('addModel')}
              </Button>
            </div>
          </div>
          {error ? <div className={styles.error}>{error}</div> : null}
          <div className={styles.panelActions}>
            <Button
              variant="outlined"
              size="s"
              onClick={() => {
                closePicker()
                setFetchError('')
                setDraft(emptyDraft())
                setEditing(false)
                setError('')
              }}
            >
              {t('cancel')}
            </Button>
            <Button variant="primary" size="s" disabled={saving} onClick={() => void save()}>
              {t(saving ? 'saving' : editing ? 'saveChanges' : 'apply')}
            </Button>
          </div>
        </div>
      </div>
      {candidates ? (
        <Modal
          title={t('modelFetchTitle')}
          closable
          className={styles.modelPicker}
          mainClassName={styles.modelPickerMain}
          onClose={closePicker}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={closePicker}>
                {t('cancel')}
              </Button>
              <Button
                variant="primary"
                size="m"
                disabled={nextModels.length === 0}
                title={nextModels.length === 0 ? t('modelFetchKeepOne') : undefined}
                onClick={adoptCandidates}
              >
                {t('modelFetchAdopt')}
              </Button>
            </>
          }
        >
          <div className={styles.modelPickerDesc}>{t('modelFetchDescription')}</div>
          <div className={styles.modelPickerToolbar}>
            <input
              className={styles.modelPickerSearch}
              type="search"
              value={candidateQuery}
              placeholder={t('modelFetchSearch')}
              aria-label={t('modelFetchSearch')}
              onChange={(e) => setCandidateQuery(e.target.value)}
            />
            <Button
              variant="outlined"
              size="s"
              disabled={visibleCandidates.length === 0}
              onClick={toggleAllVisible}
            >
              {t(allVisiblePicked ? 'modelFetchDeselectAll' : 'modelFetchSelectAll')}
            </Button>
          </div>
          <div className={styles.modelPickerMeta}>
            {t('modelFetchSelected', { count: nextModels.length, total: candidates.length })}
          </div>
          <div className={styles.modelPickerList}>
            {visibleCandidates.length === 0 ? (
              <div className={styles.modelPickerEmpty}>{t('modelFetchNoMatches')}</div>
            ) : (
              visibleCandidates.map((candidate) => (
                <label key={candidate.id} className={styles.modelPickerItem}>
                  <input
                    type="checkbox"
                    checked={isPicked(candidate.id)}
                    onChange={() => toggleCandidate(candidate.id)}
                  />
                  <span className={styles.modelPickerId} title={candidate.name}>
                    {candidate.id}
                  </span>
                  {candidate.name !== candidate.id ? (
                    <span className={styles.modelPickerName} title={candidate.name}>
                      {candidate.name}
                    </span>
                  ) : null}
                </label>
              ))
            )}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
