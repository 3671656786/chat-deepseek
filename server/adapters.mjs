import { randomUUID } from 'node:crypto'

const safeText = (v) => (typeof v === 'string' ? v : '')

/** 将 Anthropic Messages 请求体转为 OpenAI Chat Completions 请求体 */
export const anthropicToOpenAI = (body, defaultModel) => {
  const messages = []
  for (const msg of Array.isArray(body.messages) ? body.messages : []) {
    const role = msg.role === 'assistant' ? 'assistant' : 'user'
    let content = ''
    if (typeof msg.content === 'string') {
      content = msg.content
    } else if (Array.isArray(msg.content)) {
      const parts = []
      for (const block of msg.content) {
        if (block?.type === 'text') parts.push(safeText(block.text))
        else if (block?.type === 'image' && block.source?.data) {
          parts.push({
            type: 'image_url',
            image_url: { url: `data:${block.source.media_type || 'image/png'};base64,${block.source.data}` },
          })
        }
      }
      content = parts.length === 1 && typeof parts[0] === 'string' ? parts[0] : parts
    }
    messages.push({ role, content })
  }
  if (safeText(body.system)) {
    messages.unshift({ role: 'system', content: body.system })
  }
  return {
    model: body.model || defaultModel,
    messages,
    stream: true,
    ...(typeof body.max_tokens === 'number' ? { max_tokens: body.max_tokens } : {}),
    ...(typeof body.temperature === 'number' ? { temperature: body.temperature } : {}),
    ...(body.reasoning_effort ? { reasoning_effort: body.reasoning_effort } : {}),
  }
}

const sseLine = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

/**
 * 消费 OpenAI SSE 流，产出与前端 parseEvent.ts 兼容的 Anthropic SSE 事件。
 * 输入为 ReadableStream<Uint8Array>（fetch response.body）。
 */
export async function* openaiStreamToAnthropic(body, model) {
  const decoder = new TextDecoder()
  const msgId = `msg_${randomUUID().replace(/-/g, '')}`
  let buffer = ''
  let started = false
  let blockOpen = false
  let usage = { input_tokens: 0, output_tokens: 0 }
  let stopped = false

  const emit = (event, data) => sseLine(event, data)

  const handleData = (raw) => {
    if (raw === '[DONE]') return null
    let json
    try {
      json = JSON.parse(raw)
    } catch {
      return null
    }
    const out = []
    if (!started) {
      started = true
      out.push(
        emit('message_start', {
          type: 'message_start',
          message: {
            id: msgId,
            type: 'message',
            role: 'assistant',
            content: [],
            model: json.model || model || 'unknown',
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 0, output_tokens: 0 },
          },
        })
      )
    }
    const choice = Array.isArray(json.choices) ? json.choices[0] : null
    const delta = choice?.delta || {}
    const text = safeText(delta.content) + safeText(delta.reasoning_content)
    if (text) {
      if (!blockOpen) {
        blockOpen = true
        out.push(
          emit('content_block_start', {
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'text', text: '' },
          })
        )
      }
      out.push(
        emit('content_block_delta', {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text },
        })
      )
    }
    if (json.usage) {
      usage = {
        input_tokens: json.usage.prompt_tokens ?? usage.input_tokens,
        output_tokens: json.usage.completion_tokens ?? usage.output_tokens,
      }
    }
    if (choice?.finish_reason) {
      stopped = true
      if (blockOpen) {
        blockOpen = false
        out.push(emit('content_block_stop', { type: 'content_block_stop', index: 0 }))
      }
      const stopReason =
        choice.finish_reason === 'length' ? 'max_tokens' : 'end_turn'
      out.push(
        emit('message_delta', {
          type: 'message_delta',
          delta: { stop_reason: stopReason, stop_sequence: null },
          usage,
        })
      )
      out.push(emit('message_stop', { type: 'message_stop' }))
    }
    return out.join('')
  }

  const reader = body.getReader()
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let idx
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        if (!line.startsWith('data:')) continue
        const chunk = handleData(line.slice(5).trim())
        if (chunk) yield chunk
      }
    }
    buffer += decoder.decode()
    const line = buffer.trim()
    if (line.startsWith('data:')) {
      const chunk = handleData(line.slice(5).trim())
      if (chunk) yield chunk
    }
    if (!stopped) {
      if (blockOpen) yield emit('content_block_stop', { type: 'content_block_stop', index: 0 })
      yield emit('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'end_turn', stop_sequence: null },
        usage,
      })
      yield emit('message_stop', { type: 'message_stop' })
    }
  } finally {
    reader.releaseLock()
  }
}
