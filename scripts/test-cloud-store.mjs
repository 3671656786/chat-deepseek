import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
process.env.DATA_DIR = join(ROOT, 'server', 'data', 'cloud-test-tmp')

const clean = (dir) => {
  if (!existsSync(dir)) {
    return
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const target = join(dir, entry.name)
    if (entry.isDirectory()) {
      clean(target)
    } else {
      unlinkSync(target)
    }
  }
  rmdirSync(dir)
}
clean(process.env.DATA_DIR)

const { createLocalCloudStore } = await import('../server/local-cloud-store.mjs')
const store = createLocalCloudStore()
const call = (method, path, userId, body) => store.handle({ method, path, userId, body })

const log = (msg) => console.log(`  [PASS] ${msg}`)

try {
  console.log('\n=== 本机云存储边界与隔离测试 ===')

  const s1 = { schemaVersion: 1, id: 'sess_1', title: '对话一', messages: [] }
  await call('PUT', '/sessions/sess_1', 'u1', s1)
  log('PUT 基础写入')

  assert.deepEqual((await call('GET', '/sessions/sess_1', 'u1')).session, s1)
  log('GET 单条读取一致')

  // 制造相似 ID 验证精确匹配（other_sess_1 不应覆盖 sess_1）
  await call('PUT', '/sessions/other_sess_1', 'u1', { schemaVersion: 1, id: 'other_sess_1', title: '其他' })
  assert.equal((await call('GET', '/sessions/sess_1', 'u1')).session.title, '对话一')
  assert.equal((await call('GET', '/sessions/other_sess_1', 'u1')).session.title, '其他')
  log('相似会话 ID 精确匹配，无误覆盖')

  // 跨用户隔离
  assert.equal((await call('GET', '/sessions/sess_1', 'u2')).session, null)
  assert.equal((await call('GET', '/sessions', 'u2')).sessions.length, 0)
  assert.equal((await call('DELETE', '/sessions/sess_1', 'u2')).ok, true)
  assert.equal((await call('GET', '/sessions/sess_1', 'u1')).session.title, '对话一')
  log('跨用户读写/删除完全隔离')

  // 物理隔离路径
  const home = join(process.env.DATA_DIR, 'users', 'homes', 'u1', 'cloud')
  assert.ok(existsSync(home))
  assert.ok(!existsSync(join(process.env.DATA_DIR, 'users.json')))
  assert.ok(!existsSync(join(process.env.DATA_DIR, 'shares.json')))
  log('目录物理隔离：仅写 users/homes/<userId>/cloud/')

  // 非法输入
  await assert.rejects(() => call('PUT', '/sessions/../evil', 'u1', {}), /不支持/)
  await assert.rejects(() => call('PUT', '/sessions/a b', 'u1', {}), /不支持|仅允许/)
  await assert.rejects(() => call('PUT', '/sessions/sess_1', '../evil', {}), /无效用户标识/)
  log('非法路径 / key / userId 均被拒绝')

  // 覆盖同 ID 不重复占容量
  const before = (await store.usage({ userId: 'u1' })).usedBytes
  await call('PUT', '/sessions/sess_1', 'u1', s1)
  const after = (await store.usage({ userId: 'u1' })).usedBytes
  assert.equal(before, after)
  log('重复覆盖同一会话不重复占用容量')

  // 并发写入串行化
  await Promise.all(Array.from({ length: 12 }, (_, i) =>
    call('PUT', `/sessions/conc_${i}`, 'u1', { schemaVersion: 1, id: `conc_${i}`, title: `C${i}` })
  ))
  assert.equal((await call('GET', '/sessions', 'u1')).sessions.length, 14)
  log('12 个并发 PUT 全部成功且无丢失')

  // 损坏 JSON 容错
  const broken = join(home, 'chat-deepseek', 'broken.json')
  mkdirSync(dirname(broken), { recursive: true })
  writeFileSync(broken, '{not json', 'utf8')
  const list = await call('GET', '/sessions', 'u1')
  assert.ok(list.sessions.every((s) => s && s.schemaVersion === 1))
  log('单个损坏 JSON 不影响列表读取')

  // 删除与清空
  assert.equal((await call('DELETE', '/sessions/other_sess_1', 'u1')).ok, true)
  assert.equal((await call('GET', '/sessions/other_sess_1', 'u1')).session, null)
  assert.equal((await call('DELETE', '/sessions', 'u1')).ok, true)
  assert.equal((await call('GET', '/sessions', 'u1')).sessions.length, 0)
  log('单条删除与命名空间清空正常')

  console.log('\n云存储边界测试全部通过 ✅\n')
} finally {
  clean(process.env.DATA_DIR)
}
