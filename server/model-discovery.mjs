import { getCloudConfig } from './cloud-config.mjs'
import { getTemplate } from './templates.mjs'

/** 模型列表响应上限，避免用户填写任意地址返回超大响应占用内存 */
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024
const TIMEOUT_MS = 15000
const ANTHROPIC_VERSION = '2023-06-01'

const discoveryError = (message, status = 502, code = 'MODEL_DISCOVERY_FAILED') => {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

const normalizeBaseUrl = (raw) => {
  const value = String(raw || '').trim()
  if (!value) {
    throw discoveryError('请先填写 API 地址', 400, 'MODEL_DISCOVERY_BAD_REQUEST')
  }
  let url
  try {
    url = new URL(value)
  } catch {
    throw discoveryError('API 地址格式不正确，需以 http:// 或 https:// 开头', 400, 'MODEL_DISCOVERY_BAD_REQUEST')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw discoveryError('API 地址仅支持 http 或 https', 400, 'MODEL_DISCOVERY_BAD_REQUEST')
  }
  return value.replace(/\/+$/, '')
}

/** 读取响应体但不超过上限，防止恶意/异常网关拖垮服务 */
const readBounded = async (response) => {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => {})
    throw discoveryError('提供商返回的模型列表过大，无法解析')
  }
  if (!response.body) {
    return ''
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_RESPONSE_BYTES) {
        throw discoveryError('提供商返回的模型列表过大，无法解析')
      }
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(body)
}

const upstreamMessage = (text) => {
  try {
    const body = JSON.parse(text)
    const raw = body?.error
    if (typeof raw === 'string') return raw.slice(0, 200)
    if (raw && typeof raw === 'object' && typeof raw.message === 'string') return raw.message.slice(0, 200)
    if (typeof body?.message === 'string') return body.message.slice(0, 200)
  } catch {
    // 非 JSON 错误直接忽略，仅展示状态码
  }
  const plain = String(text || '').trim()
  return plain ? plain.slice(0, 200) : ''
}

/**
 * 解析各家模型列表格式：
 * - OpenAI / Anthropic：{ data: [{ id, display_name?, name? }] }
 * - 部分网关：{ models: [...] }、{ models: { alias: { id } } } 或直接数组
 */
const extractModels = (body) => {
  let rows = null
  if (Array.isArray(body?.data)) {
    rows = body.data.map((raw) => ({ key: '', raw }))
  } else if (Array.isArray(body?.models)) {
    rows = body.models.map((raw) => ({ key: '', raw }))
  } else if (Array.isArray(body)) {
    rows = body.map((raw) => ({ key: '', raw }))
  } else if (body?.models && typeof body.models === 'object') {
    rows = Object.entries(body.models).map(([key, raw]) => ({ key, raw }))
  }
  if (!rows) {
    throw discoveryError('提供商返回的模型列表格式无法识别，请手动填写模型')
  }
  const models = new Map()
  for (const { key, raw } of rows) {
    let id = ''
    let name = ''
    if (typeof raw === 'string') {
      id = raw
    } else if (raw && typeof raw === 'object') {
      id = key || (typeof raw.id === 'string' ? raw.id : typeof raw.model === 'string' ? raw.model : '')
      if (typeof raw.display_name === 'string') name = raw.display_name
      else if (typeof raw.displayName === 'string') name = raw.displayName
      else if (typeof raw.name === 'string' && !key) name = raw.name
    }
    const modelId = String(id || '').trim()
    if (!modelId || models.has(modelId)) continue
    models.set(modelId, { id: modelId, name: String(name || modelId).trim() || modelId })
    if (models.size >= 5000) break
  }
  return [...models.values()]
}

/** 按协议和模板生成若干候选模型列表地址；优先标准地址，404/405 时回退 */
const buildCandidateUrls = (baseUrl, protocol, templateId) => {
  const root = baseUrl.replace(/\/+$/, '')
  const noV1 = root.endsWith('/v1') ? root.slice(0, -3) : root
  const urls = []
  const add = (url) => {
    if (url && !urls.includes(url)) urls.push(url)
  }
  if (templateId === 'deepseek') {
    add(`${root}/models`)
    add(`${noV1}/v1/models`)
  } else if (protocol === 'anthropic') {
    add(`${noV1}/v1/models?limit=1000`)
    add(`${root}/models`)
    if (/\/anthropic$/.test(root)) add(`${root.replace(/\/anthropic$/, '')}/v1/models?limit=1000`)
  } else {
    add(`${root}/models`)
    add(`${noV1}/v1/models`)
  }
  return urls
}

const httpHeaders = (protocol, templateId, apiKey) => {
  const headers = { Accept: 'application/json' }
  if (!apiKey) {
    return headers
  }
  if (protocol === 'anthropic' && templateId !== 'deepseek') {
    headers['x-api-key'] = apiKey
    headers['anthropic-version'] = ANTHROPIC_VERSION
    // 兼容部分要求 Bearer 的 Anthropic 兼容网关
    headers.Authorization = `Bearer ${apiKey}`
  } else {
    headers.Authorization = `Bearer ${apiKey}`
    if (protocol === 'anthropic') {
      headers['x-api-key'] = apiKey
    }
  }
  return headers
}

/**
 * 向提供商模型列表接口发起询问（服务端代为请求，解决浏览器跨域问题）。
 * 草稿携带的地址/协议/密钥优先；密钥留空时回退到该用户云端已保存的提供商的密钥。
 */
export const discoverProviderModels = async (userId, input = {}) => {
  const cloud = getCloudConfig(userId) || {}
  const providers = Array.isArray(cloud.providers) ? cloud.providers : []
  const providerId = typeof input.providerId === 'string' ? input.providerId.trim().slice(0, 80) : ''
  const stored = providerId ? providers.find((p) => p && p.id === providerId) : undefined

  const protocol = input.protocol === 'anthropic' || input.protocol === 'openai'
    ? input.protocol
    : stored?.protocol || 'openai'
  const templateId = (
    (typeof input.template === 'string' && input.template.trim()) ||
    stored?.template ||
    (protocol === 'anthropic' ? 'anthropic-compatible' : 'openai-compatible')
  ).slice(0, 80)
  const template = getTemplate(templateId)
  const knownTemplateBaseUrl = ['deepseek', 'openai', 'anthropic'].includes(templateId)
    ? template?.baseUrl || ''
    : ''
  const baseUrl = normalizeBaseUrl(
    (typeof input.baseUrl === 'string' && input.baseUrl.trim()) ||
    stored?.baseUrl ||
    knownTemplateBaseUrl
  )
  const inputKey = typeof input.apiKey === 'string' ? input.apiKey.trim().slice(0, 1000) : ''
  const apiKey = inputKey ||
    stored?.apiKey ||
    (templateId === 'deepseek' ? cloud.apiKey || '' : '') ||
    ''

  const candidates = buildCandidateUrls(baseUrl, protocol, templateId)
  const headers = httpHeaders(protocol, templateId, apiKey)
  let lastError = null

  for (let i = 0; i < candidates.length; i += 1) {
    const url = candidates[i]
    let response
    try {
      response = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw discoveryError(`请求超时（${Math.round(TIMEOUT_MS / 1000)} 秒），请检查 API 地址或网络`)
      }
      throw discoveryError(`无法连接提供商：${error?.message || String(error)}`)
    }
    if ((response.status === 404 || response.status === 405) && i < candidates.length - 1) {
      await response.body?.cancel().catch(() => {})
      continue
    }
    if (!response.ok) {
      const text = await readBounded(response).catch(() => '')
      const detail = upstreamMessage(text)
      const hint = response.status === 401 || response.status === 403 ? '，请检查 API Key 是否正确' : ''
      lastError = discoveryError(`提供商返回 HTTP ${response.status}${hint}${detail ? `：${detail}` : ''}`)
      throw lastError
    }
    const text = await readBounded(response)
    let body
    try {
      body = JSON.parse(text)
    } catch {
      throw discoveryError('提供商返回的不是合法 JSON，无法解析模型列表')
    }
    const models = extractModels(body)
    return { models, protocol, template: templateId }
  }
  throw lastError || discoveryError('未能获取模型列表')
}
