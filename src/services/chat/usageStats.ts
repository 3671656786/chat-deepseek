import { getVisibleMessages } from './branches.js'
import { CONTEXT_LIMIT, summarizeUsage, type UsageParts } from './usage.js'
import type { Session } from './types.js'

export { CONTEXT_LIMIT, summarizeUsage, type UsageParts } from './usage.js'

export type SessionStats = UsageParts & {
  rounds: number
  steps: number
  modelTime: number
  ttft: number
  tps: number
}

/** 汇总当前可见消息的用量与耗时，统一状态条与用量弹窗口径 */
export const computeSessionStats = (session: Session): SessionStats => {
  const messages = getVisibleMessages(session)
  let rounds = 0
  let steps = 0
  let cacheRead = 0
  let uncachedInput = 0
  let output = 0
  let modelMs = 0
  let ttftMs = 0
  let ttftCount = 0

  messages.forEach((m, index) => {
    if (m.role === 'user') {
      rounds += 1
      return
    }
    steps += 1
    const parts = summarizeUsage(m.usage)
    cacheRead += parts.cacheRead
    uncachedInput += parts.uncachedInput
    output += parts.output

    const blocks = m.blocks || []
    let lastEnd: number | undefined
    for (const b of blocks) {
      if (b.type === 'thinking') {
        if (b.startedAt && b.endedAt && b.endedAt > b.startedAt) {
          modelMs += b.endedAt - b.startedAt
        }
        if (b.endedAt) {
          ttftMs += b.endedAt - m.createdAt
          ttftCount += 1
        }
      }
      if ('endedAt' in b && typeof b.endedAt === 'number') {
        lastEnd = Math.max(lastEnd ?? 0, b.endedAt)
      }
    }
    // 若包含输出阶段，用「消息创建 → 最后一块结束」计入总用时，避免只用思考时长高估 TPS
    const duration = lastEnd && lastEnd > m.createdAt
      ? lastEnd - m.createdAt
      : (messages[index + 1]?.createdAt && messages[index + 1].createdAt > m.createdAt
          ? messages[index + 1].createdAt - m.createdAt
          : 0)
    if (duration > 0 && duration < 10 * 60 * 1000) {
      modelMs = Math.max(modelMs, duration)
    }
  })

  const inputTotal = cacheRead + uncachedInput
  return {
    rounds,
    steps,
    cacheRead,
    uncachedInput,
    output,
    total: inputTotal + output,
    cacheHit: inputTotal > 0 ? (cacheRead / inputTotal) * 100 : 0,
    contextPercent: Math.min(100, (inputTotal / CONTEXT_LIMIT) * 100),
    modelTime: modelMs / 1000,
    ttft: ttftCount > 0 ? ttftMs / ttftCount / 1000 : 0,
    tps: modelMs > 0 ? (output / modelMs) * 1000 : 0,
  }
}
