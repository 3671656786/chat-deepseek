import type { MessageUsage } from '../api/types.js'

/** DeepSeek V4.1-Flash / V4-Pro 官方上下文长度：1M tokens */
export const CONTEXT_LIMIT = 1_000_000

export type UsageParts = {
  cacheRead: number
  uncachedInput: number
  output: number
  total: number
  cacheHit: number
  contextPercent: number
}

export const summarizeUsage = (usage: MessageUsage | undefined): UsageParts => {
  const cacheRead = usage?.cache_read_input_tokens || 0
  const uncachedInput = (usage?.input_tokens || 0) + (usage?.cache_creation_input_tokens || 0)
  const output = usage?.output_tokens || 0
  const inputTotal = cacheRead + uncachedInput
  return {
    cacheRead,
    uncachedInput,
    output,
    total: inputTotal + output,
    cacheHit: inputTotal > 0 ? (cacheRead / inputTotal) * 100 : 0,
    // 对话长度按输入 token 占上下文比例，与官方「对话长度已用」口径一致
    contextPercent: Math.min(100, (inputTotal / CONTEXT_LIMIT) * 100),
  }
}

