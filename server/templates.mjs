/** 预设常见模型 API 模板；protocol 决定后端网关的出站协议适配方式 */
export const PROVIDER_TEMPLATES = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'anthropic',
    baseUrl: 'https://api.deepseek.com',
    messagesPath: '/anthropic/v1/messages',
    modelsPath: '/models',
    defaultModel: 'deepseek-flash',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    messagesPath: '/chat/completions',
    modelsPath: '/models',
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    messagesPath: '/v1/messages',
    modelsPath: '/v1/models',
    defaultModel: 'claude-sonnet-4-5',
  },
  {
    id: 'openai-compatible',
    name: '自定义 OpenAI 兼容',
    protocol: 'openai',
    baseUrl: 'https://api.example.com/v1',
    messagesPath: '/chat/completions',
    modelsPath: '/models',
    defaultModel: '',
  },
  {
    id: 'anthropic-compatible',
    name: '自定义 Anthropic 兼容',
    protocol: 'anthropic',
    baseUrl: 'https://api.example.com',
    messagesPath: '/anthropic/v1/messages',
    modelsPath: '/models',
    defaultModel: '',
  },
]

export const getTemplate = (id) => PROVIDER_TEMPLATES.find((t) => t.id === id)
