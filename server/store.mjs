import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { USERS_FILE } from './config.mjs'

export const loadUsers = () => {
  try {
    const value = JSON.parse(readFileSync(USERS_FILE, 'utf8'))
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

/**
 * 云端保存适配器预留：
 * 后续接入另一个项目的 API 时，调用 setCloudStore({ pull, push, deleteSession })
 * 替换默认的未配置实现即可，上层 REST 接口与鉴权无需改动。
 *
 * 统一会话格式（跨模型兼容）：
 * {
 *   schemaVersion: 1,
 *   id, title, createdAt, updatedAt,
 *   messages: [{ id, role, content, model?, provider?, createdAt, ... }]
 * }
 */
let cloudStore = null

export const setCloudStore = (adapter) => {
  cloudStore = adapter
}

export const getCloudStore = () => cloudStore

export const cloudNotConfigured = () => {
  const error = new Error('云端保存尚未配置：请接入外部项目 API 后启用')
  error.status = 501
  error.code = 'CLOUD_NOT_CONFIGURED'
  return error
}
