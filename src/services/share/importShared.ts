import * as db from '../chat/db.js'
import type { FileAttachment, Message, Session } from '../chat/types.js'
import type { PublicShare, SharedMessage } from '../share.js'

const toMessage = (m: SharedMessage): Message | null => {
  if (m.role !== 'user' && m.role !== 'assistant') {
    return null
  }
  const createdAt = Number(m.createdAt) || Date.now()
  if (m.role === 'user') {
    return {
      id: m.id || `u_${createdAt}`,
      role: 'user',
      content: m.content || '',
      files: Array.isArray(m.files) ? (m.files as FileAttachment[]) : [],
      createdAt,
    }
  }
  const blocks = (Array.isArray(m.blocks) ? m.blocks : [])
    .filter((b) => b.type === 'text' || b.type === 'thinking')
    .map((b) => {
      if (b.type === 'thinking') {
        return {
          type: 'thinking' as const,
          thinking: b.thinking || '',
          ...(b.startedAt ? { startedAt: b.startedAt } : {}),
          ...(b.endedAt ? { endedAt: b.endedAt } : {}),
          ...(b.elapsedSeconds ? { elapsedSeconds: b.elapsedSeconds } : {}),
        }
      }
      return { type: 'text' as const, text: b.text || '' }
    })
  if (blocks.length === 0 && m.content) {
    blocks.push({ type: 'text', text: m.content })
  }
  return {
    id: m.id || `a_${createdAt}`,
    role: 'assistant',
    createdAt,
    model: null,
    prefix: false,
    status: 'done',
    blocks,
  }
}

/** 将分享的只读会话导入本机 IndexedDB，返回新会话 ID 列表 */
export const importSharedSessions = async (share: PublicShare): Promise<string[]> => {
  const existing = new Set((await db.loadSessionSummaries()).map((s) => s.id))
  const ids: string[] = []
  for (const s of share.sessions || []) {
    const baseId = String(s.id || `shared_${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, '_')
    const id = existing.has(baseId) ? `${baseId}_imp_${Date.now().toString(36)}` : baseId
    const session: Session = {
      id,
      title: s.title || '导入的对话',
      createdAt: Number(s.createdAt) || Date.now(),
      updatedAt: Date.now(),
      messages: (s.messages || []).map(toMessage).filter((m): m is Message => Boolean(m)),
    }
    await db.saveSession(session)
    existing.add(id)
    ids.push(id)
  }
  return ids
}
