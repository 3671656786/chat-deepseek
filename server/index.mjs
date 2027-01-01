import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { join, extname, resolve, sep } from 'node:path'
import { config, DIST_DIR } from './config.mjs'
import { PROVIDER_TEMPLATES, getTemplate } from './templates.mjs'
import { anthropicToOpenAI, openaiStreamToAnthropic } from './adapters.mjs'
import { extractBearer, verifyToken, register, login, getUserById } from './auth.mjs'
import { setCloudStore, getCloudStore, cloudNotConfigured } from './store.mjs'
import {
  isParseFlowMode, startDeviceAuth, pollDeviceAuth,
} from './parseflow.mjs'
import { listShares, createShare, deleteShare, getPublicShare, renderSharePage } from './shares.mjs'
import { createLocalCloudStore } from './local-cloud-store.mjs'
import { saveCloudConfig, getCloudConfig, deleteCloudConfig, getCloudConfigBytes } from './cloud-config.mjs'
import { discoverProviderModels } from './model-discovery.mjs'

// 所有登录账号（本机账号 / ParseFlow 账号）统一启用云端保存：
// 会话按 userId 存在本机 server/data/users/homes/<userId>/cloud/，与平台数据物理隔离
setCloudStore(createLocalCloudStore())

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

const sendJson = (res, status, data) => {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

const readBody = async (req, limit = 20 * 1024 * 1024) => {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) {
      const err = new Error('请求体过大')
      err.status = 413
      throw err
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const parseJson = async (req) => {
  const raw = await readBody(req)
  try {
    return JSON.parse(raw.toString('utf8') || '{}')
  } catch {
    const err = new Error('请求体不是合法 JSON')
    err.status = 400
    throw err
  }
}

/**
 * 解析当前用户的接入配置：密钥与模型只从服务端加密保存的云端配置读取，
 * 客户端仅传 X-Provider-Id 指定提供商，无法用请求头注入任意密钥或上游地址。
 * overrideKey 仅用于 /models 校验尚未保存的新 Key。
 */
const resolveProvider = (req, userId, overrideKey = '') => {
  const cloud = getCloudConfig(userId) || {}
  const providers = Array.isArray(cloud.providers) ? cloud.providers : []
  const requestedId = String(req.headers['x-provider-id'] || '').trim()
  const requestedProvider = requestedId ? providers.find((p) => p.id === requestedId) : undefined
  if (
    requestedId &&
    !requestedProvider &&
    !(requestedId === 'deepseek' && providers.length === 0)
  ) {
    const err = new Error('模型提供商配置尚未同步，请稍后重试或在设置中重新保存')
    err.status = 409
    err.code = 'PROVIDER_NOT_SYNCED'
    throw err
  }
  const selected =
    requestedProvider ||
    providers.find((p) => p.id === cloud.activeProviderId) ||
    providers[0]
  const base = {
    ...config.defaultProvider,
    ...(selected
      ? {
          template: selected.template,
          protocol: selected.protocol,
          baseUrl: selected.baseUrl,
          apiKey: selected.apiKey,
        }
      : {}),
  }
  // 兼容旧版仅保存顶层 apiKey 的配置
  if (!base.apiKey && cloud.apiKey && (!selected || selected.id === 'deepseek')) {
    base.apiKey = cloud.apiKey
  }
  if (overrideKey) {
    base.apiKey = overrideKey
  }
  const tpl = getTemplate(base.template)
  return {
    ...base,
    // 请求体缺省时的模型兜底：优先当前提供商的模型列表 / 账号当前模型
    model: selected?.models?.[0] || cloud.activeModel || config.defaultProvider.model,
    protocol: base.protocol || tpl?.protocol || 'anthropic',
    baseUrl: (base.baseUrl || tpl?.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, ''),
    messagesPath: base.messagesPath || tpl?.messagesPath || (base.protocol === 'openai' ? '/chat/completions' : '/anthropic/v1/messages'),
    modelsPath: base.modelsPath || tpl?.modelsPath || '/models',
  }
}

/** 语音工具固定走 DeepSeek 官方接口，密钥取账号云端配置 */
const resolveToolsProvider = (userId) => {
  const cloud = getCloudConfig(userId) || {}
  const providers = Array.isArray(cloud.providers) ? cloud.providers : []
  const deepseek = providers.find((p) => p.id === 'deepseek')
  const baseUrl = (deepseek?.baseUrl || config.defaultProvider.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '')
  const apiKey = deepseek?.apiKey || cloud.apiKey || ''
  return { baseUrl, apiKey }
}

const authHeaders = (provider, extra = {}) => ({
  Authorization: `Bearer ${provider.apiKey || ''}`,
  'x-api-key': provider.apiKey || '',
  ...extra,
})

const relayResponse = async (res, upstream) => {
  const headers = {}
  for (const [key, value] of upstream.headers.entries()) {
    if (['content-encoding', 'transfer-encoding', 'connection'].includes(key.toLowerCase())) continue
    headers[key] = value
  }
  res.writeHead(upstream.status, headers)
  if (upstream.body) {
    for await (const chunk of upstream.body) res.write(chunk)
  }
  res.end()
}

/** 统一网关：必须登录；把不同协议的上游转换为前端现有的 Anthropic SSE 事件流 */
const handleGateway = async (req, res, pathname) => {
  const userId = await verifyToken(extractBearer(req))
  if (!userId) {
    sendJson(res, 401, { error: { message: '请先登录', code: 'UNAUTHORIZED' } })
    return
  }

  // GET /models：校验 Key 或列出模型；使用 X-Verify-Key 校验尚未保存的新 Key
  if (pathname === '/models' && req.method === 'GET') {
    const verifyKey = String(req.headers['x-verify-key'] || '').trim()
    const provider = resolveProvider(req, userId, verifyKey)
    if (!provider.apiKey) {
      sendJson(res, 400, { error: { message: '请先在设置中配置 API Key', code: 'API_KEY_MISSING' } })
      return
    }
    const upstream = await fetch(`${provider.baseUrl}${provider.modelsPath}`, {
      method: 'GET',
      headers: authHeaders(provider),
    })
    await relayResponse(res, upstream)
    return
  }

  // /v1/tools/*（ASR/TTS）：透传到 DeepSeek 官方接口
  if (pathname.startsWith('/v1/tools/')) {
    const tools = resolveToolsProvider(userId)
    if (!tools.apiKey) {
      sendJson(res, 400, { error: { message: '请先在设置中配置 API Key', code: 'API_KEY_MISSING' } })
      return
    }
    const upstreamUrl = `${tools.baseUrl}${pathname}`
    const headers = authHeaders(tools, {
      ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
    })
    const body = req.method === 'POST' ? await readBody(req) : undefined
    const upstream = await fetch(upstreamUrl, { method: req.method, headers, body })
    await relayResponse(res, upstream)
    return
  }

  const provider = resolveProvider(req, userId)
  if (!provider.apiKey) {
    sendJson(res, 400, { error: { message: '请先在设置中配置 API Key', code: 'API_KEY_MISSING' } })
    return
  }

  // POST /anthropic/v1/messages：对话主入口
  if (pathname === '/anthropic/v1/messages' && req.method === 'POST') {
    const body = await parseJson(req)
    if (provider.protocol === 'openai') {
      const payload = anthropicToOpenAI(body, provider.model)
      const upstream = await fetch(`${provider.baseUrl}${provider.messagesPath}`, {
        method: 'POST',
        headers: authHeaders(provider, {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        }),
        body: JSON.stringify(payload),
        signal: req.signal,
      })
      if (!upstream.ok) {
        const text = await upstream.text()
        res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'text/plain' })
        res.end(text)
        return
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      })
      for await (const chunk of openaiStreamToAnthropic(upstream.body, payload.model)) {
        res.write(chunk)
      }
      res.end()
      return
    }
    const upstream = await fetch(`${provider.baseUrl}${provider.messagesPath}`, {
      method: 'POST',
      headers: authHeaders(provider, {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(req.headers['anthropic-beta']
          ? { 'anthropic-beta': req.headers['anthropic-beta'] }
          : provider.beta
            ? { 'anthropic-beta': 'files-api-2025-04-14' }
            : {}),
      }),
      body: JSON.stringify({ ...body, model: body.model || provider.model, stream: true }),
      signal: req.signal,
    })
    await relayResponse(res, upstream)
    return
  }

  // /anthropic/v1/files：附件透传
  if (pathname.startsWith('/anthropic/v1/files')) {
    const upstreamUrl = `${provider.baseUrl}/anthropic/v1/files${pathname.slice('/anthropic/v1/files'.length)}`
    const headers = authHeaders(provider, {
      ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
      ...(req.headers['anthropic-beta'] ? { 'anthropic-beta': req.headers['anthropic-beta'] } : {}),
    })
    const method = req.method === 'DELETE' ? 'DELETE' : 'POST'
    const body = method === 'POST' ? await readBody(req) : undefined
    const upstream = await fetch(upstreamUrl, { method, headers, body })
    await relayResponse(res, upstream)
    return
  }

  sendJson(res, 404, { error: { message: `未知网关路径: ${pathname}` } })
}

const handleApi = async (req, res, pathname) => {
  // 模型模板列表（公开）
  if (pathname === '/api/templates' && req.method === 'GET') {
    sendJson(res, 200, { templates: PROVIDER_TEMPLATES })
    return
  }
  // 账号模式与注册引导（公开）
  if (pathname === '/api/auth/config' && req.method === 'GET') {
    sendJson(res, 200, {
      authMode: config.authMode,
      parseflowEnabled: isParseFlowMode(),
      signupUrl: `${config.parseflow.base}/`,
      deviceAuthEnabled: isParseFlowMode(),
    })
    return
  }
  // 设备授权登录（仅 PF 模式）
  if (pathname === '/api/pf-auth/start' && req.method === 'POST') {
    if (!isParseFlowMode()) {
      sendJson(res, 403, { error: { message: 'ParseFlow 账号模式未启用' } })
      return
    }
    const { deviceName } = await parseJson(req)
    const result = await startDeviceAuth(deviceName || 'chat-deepseek')
    sendJson(res, result.error ? 502 : 200, result)
    return
  }
  if (pathname === '/api/pf-auth/wait' && (req.method === 'POST' || req.method === 'GET')) {
    if (!isParseFlowMode()) {
      sendJson(res, 403, { error: { message: 'ParseFlow 账号模式未启用' } })
      return
    }
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
    const device = url.searchParams.get('device') || (await parseJson(req).catch(() => ({}))).deviceCode
    const result = await pollDeviceAuth(device)
    sendJson(res, result.error ? 400 : 200, result)
    return
  }
  // 健康状态
  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      cloudConfigured: Boolean(getCloudStore()),
      authMode: config.authMode,
      defaultTemplate: config.defaultProvider.template,
    })
    return
  }
  // 注册：ParseFlow 模式下不支持本站注册，须前往 ParseFlow 注册并绑定
  if (pathname === '/api/auth/register' && req.method === 'POST') {
    if (isParseFlowMode()) {
      sendJson(res, 403, { error: { message: 'ParseFlow 模式下不支持本地注册，请前往 ParseFlow 注册账号并绑定外部应用' } })
      return
    }
    const { username, password } = await parseJson(req)
    const result = await register(username, password)
    sendJson(res, result.error ? 400 : 201,
      result.error ? { error: { message: result.error } } : result)
    return
  }
  // 登录
  if (pathname === '/api/auth/login' && req.method === 'POST') {
    const { username, password } = await parseJson(req)
    const result = await login(username, password)
    // 统一错误信封为 { error: { message } }，让前端能展示 PF 返回的具体 message
    sendJson(res, result.error ? 401 : 200,
      result.error ? { error: { message: result.error } } : result)
    return
  }
  // 登录后：按草稿配置向提供商查询可用模型列表（服务端代请求，避免浏览器跨域）
  if (pathname === '/api/provider/models' && req.method === 'POST') {
    const userId = await verifyToken(extractBearer(req))
    if (!userId) {
      sendJson(res, 401, { error: { message: '请先登录' } })
      return
    }
    const input = await parseJson(req)
    const result = await discoverProviderModels(userId, input)
    sendJson(res, 200, result)
    return
  }
  // 当前用户 + 云同步接口：必须登录
  if (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/cloud/')) {
    const userId = await verifyToken(extractBearer(req))
    if (!userId) {
      sendJson(res, 401, { error: { message: '请先登录' } })
      return
    }
    if (pathname === '/api/auth/me' && req.method === 'GET') {
      sendJson(res, 200, { user: getUserById(userId) })
      return
    }
    if (pathname === '/api/cloud/config') {
      if (req.method === 'GET') {
        sendJson(res, 200, { config: getCloudConfig(userId) })
        return
      }
      if (req.method === 'PUT') {
        saveCloudConfig(userId, await parseJson(req))
        sendJson(res, 200, { ok: true })
        return
      }
      if (req.method === 'DELETE') {
        deleteCloudConfig(userId)
        sendJson(res, 200, { ok: true })
        return
      }
    }
    // 云端已用容量：对话 + 云端配置（API Key/模型）合计 50MB/号
    if (pathname === '/api/cloud/usage' && req.method === 'GET') {
      const dataBytes = getCloudConfigBytes(userId)
      const store = getCloudStore()
      const sessionUsage = typeof store?.usage === 'function'
        ? await store.usage({ userId })
        : { usedBytes: 0, count: 0, limitMB: 50 }
      const usedBytes = sessionUsage.usedBytes + dataBytes
      const limitMB = sessionUsage.limitMB || 50
      sendJson(res, 200, {
        ...sessionUsage,
        usedBytes,
        usedMB: Math.round((usedBytes / 1024 / 1024) * 10000) / 10000,
        limitMB,
        percent: Math.min(100, Math.round((usedBytes / (limitMB * 1024 * 1024)) * 10000) / 100),
        sessionsBytes: sessionUsage.usedBytes,
        dataBytes,
      })
      return
    }
    if (pathname.startsWith('/api/cloud/')) {
      const store = getCloudStore()
      if (!store) throw cloudNotConfigured()
      const query = new URL(req.url, `http://${req.headers.host || 'localhost'}`).searchParams
      // 轻量清单：只返回 id/updatedAt/size，供定时同步判断哪些会话需要拉取
      if (pathname === '/api/cloud/sessions/manifest' && req.method === 'GET') {
        if (typeof store.manifest !== 'function') {
          sendJson(res, 200, { sessions: null })
          return
        }
        sendJson(res, 200, await store.manifest({ userId }))
        return
      }
      // 流式下载全部会话（SSE）：start -> session* -> done，前端逐条写入并更新进度
      if (
        pathname === '/api/cloud/sessions' &&
        req.method === 'GET' &&
        query.get('stream') === '1' &&
        typeof store.streamSessions === 'function'
      ) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        })
        const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        try {
          for await (const item of store.streamSessions({ userId })) {
            if (item.type === 'start') {
              send('start', { total: item.total, totalBytes: item.totalBytes })
            } else if (item.type === 'session') {
              send('session', {
                index: item.index,
                total: item.total,
                size: item.size,
                session: item.session,
              })
            }
          }
          send('done', { ok: true })
        } catch (err) {
          send('error', { message: err.message || '读取云端会话失败', code: err.code })
        }
        res.end()
        return
      }
      // 统一会话格式透传给外部云存储适配器
      const result = await store.handle({
        method: req.method,
        path: pathname.slice('/api/cloud'.length),
        query,
        userId,
        body: ['POST', 'PUT', 'PATCH'].includes(req.method) ? await parseJson(req) : null,
      })
      sendJson(res, 200, result)
      return
    }
  }
  // 公开分享内容：无需登录，用于 /share/<id> 只读页
  const publicShare = /^\/api\/public\/shares\/([A-Za-z0-9_-]+)$/.exec(pathname)
  if (publicShare && req.method === 'GET') {
    const share = getPublicShare(publicShare[1])
    if (!share) {
      sendJson(res, 404, { error: { message: '分享链接不存在或已过期' } })
      return
    }
    sendJson(res, 200, { share })
    return
  }
  // 分享链接：需登录，每用户最多 10 个活跃分享
  if (pathname.startsWith('/api/shares')) {
    const userId = await verifyToken(extractBearer(req))
    if (!userId) {
      sendJson(res, 401, { error: { message: '请先登录' } })
      return
    }
    if (pathname === '/api/shares' && req.method === 'GET') {
      sendJson(res, 200, { shares: listShares(userId).map(({ id, createdAt, expiresAt, sessions }) => ({
        id, createdAt, expiresAt, count: sessions.length, title: sessions[0]?.title || '',
      })) })
      return
    }
    if (pathname === '/api/shares' && req.method === 'POST') {
      const { sessions, username } = await parseJson(req)
      sendJson(res, 201, createShare(userId, sessions, username))
      return
    }
    const m = /^\/api\/shares\/([A-Za-z0-9_-]+)$/.exec(pathname)
    if (m && req.method === 'DELETE') {
      deleteShare(userId, m[1])
      sendJson(res, 200, { ok: true })
      return
    }
  }
  sendJson(res, 404, { error: { message: '未知 API' } })
}

const serveStatic = async (res, pathname) => {
  let target = resolve(join(DIST_DIR, pathname))
  if (target !== DIST_DIR && !target.startsWith(DIST_DIR + sep)) {
    res.writeHead(403).end('Forbidden')
    return
  }
  let info = await stat(target).catch(() => null)
  if (info?.isDirectory()) {
    target = join(target, 'index.html')
    info = await stat(target).catch(() => null)
  }
  if (!info) target = join(DIST_DIR, 'index.html')
  const body = await readFile(target).catch(() => null)
  if (!body) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('dist 不存在，请先运行 deploy 构建')
    return
  }
  res.writeHead(200, {
    'Content-Type': MIME[extname(target).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  })
  res.end(body)
}

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent((req.url || '/').split('?')[0])
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname)
    } else if (/^\/(?:share|s)\/[A-Za-z0-9_-]+$/.test(pathname)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
      res.end(renderSharePage())
    } else if (
      pathname === '/models' ||
      pathname === '/anthropic/v1/messages' ||
      pathname.startsWith('/anthropic/v1/files') ||
      pathname.startsWith('/v1/tools/')
    ) {
      await handleGateway(req, res, pathname)
    } else {
      await serveStatic(res, pathname)
    }
  } catch (err) {
    const status = err.status || (err.cause?.code === 'ECONNREFUSED' ? 502 : 500)
    sendJson(res, status, {
      error: {
        message: err.message || '服务器内部错误',
        ...(err.code ? { code: err.code } : {}),
      },
    })
  }
})

server.listen(config.port, config.host, () => {
  console.log(`Chat-DeepSeek server running at http://${config.host}:${config.port}`)
})
