import { jsonRequest } from './account.js'
import { useSettings } from './settings.js'

export type DiscoveredModel = {
  id: string
  name: string
}

export type ProviderModelsInput = {
  providerId?: string
  template?: string
  protocol: 'anthropic' | 'openai'
  baseUrl: string
  apiKey?: string
}

/** 向提供商询问可用模型（由服务端代请求，自动带当前账号的云端密钥兜底） */
export const fetchProviderModels = async (
  input: ProviderModelsInput,
  signal?: AbortSignal
): Promise<DiscoveredModel[]> => {
  const token = useSettings.getState().accountToken
  const data = await jsonRequest('/api/provider/models', input, token, 'POST', signal)
  const raw = Array.isArray(data.models) ? data.models : []
  const models: DiscoveredModel[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const record = item as { id?: unknown; name?: unknown }
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (!id) {
      continue
    }
    const name = typeof record.name === 'string' && record.name.trim() ? record.name.trim() : id
    models.push({ id, name })
  }
  return models
}
