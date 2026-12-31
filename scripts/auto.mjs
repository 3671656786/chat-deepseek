import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync,
  readdirSync, unlinkSync, copyFileSync,
} from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect as netConnect } from 'node:net'
import { get as httpGet } from 'node:http'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = join(ROOT, 'server', 'data')
const PID_FILE = join(DATA_DIR, 'server.pid')
const LOG_FILE = join(DATA_DIR, 'server.log')
const REPO = 'https://github.com/3671656786/chat-deepseek.git'
const PROXY_REPO = 'https://gh-proxy.com/https://github.com/3671656786/chat-deepseek.git'
const PM2_NAME = 'chat-deepseek'
const PORT = Number(process.env.PORT) || 3000
const IS_WIN = process.platform === 'win32'

const C = process.stdout.isTTY
  ? { g: '\x1b[32m', y: '\x1b[33m', r: '\x1b[31m', n: '\x1b[0m' }
  : { g: '', y: '', r: '', n: '' }

const info = (m) => console.log(`${C.g}[INFO]${C.n} ${m}`)
const warn = (m) => console.log(`${C.y}[WARN]${C.n} ${m}`)
const fail = (m) => console.log(`${C.r}[FAIL]${C.n} ${m}`)
const ok = (m) => console.log(`${C.g}[OK]${C.n} ${m}`)

/** 同步执行普通命令（git / node / pnpm / npm），带超时防止挂起 */
const run = (cmd, args = [], opts = {}) => {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd || ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...(opts.env || {}) },
    shell: IS_WIN && opts.shell !== false,
    windowsHide: true,
    timeout: opts.timeout || 120000,
    maxBuffer: 16 * 1024 * 1024,
  })
  return {
    ok: r.status === 0,
    status: r.status ?? -1,
    out: `${r.stdout || ''}${r.stderr || ''}`.trim(),
  }
}

/** 解析全局 pm2 可执行文件路径，排除项目目录内同名脚本以免递归劫持 */
const pm2Bin = (() => {
  if (!IS_WIN) {
    const r = spawnSync('which', ['pm2'], { encoding: 'utf8' })
    return r.status === 0 ? r.stdout.trim().split('\n')[0] : 'pm2'
  }
  const r = spawnSync('where', ['pm2'], { encoding: 'utf8', shell: true })
  const candidates = (r.stdout || '').trim().split('\n').map((s) => s.trim()).filter(Boolean)
  const globalCmd = candidates.find(
    (p) => /\.cmd$/i.test(p) && !resolve(p).toLowerCase().startsWith(ROOT.toLowerCase())
  )
  return globalCmd || candidates.find((p) => !resolve(p).toLowerCase().startsWith(ROOT.toLowerCase())) || 'pm2'
})()

/**
 * 异步执行 pm2 命令：Windows 下 pm2 daemon 会继承 stdio，
 * 用 spawnSync 会永久等待管道关闭，因此必须异步 + 超时 + 杀进程树。
 */
const runPm2 = (args = [], timeout = 20000) =>
  new Promise((resolve) => {
    const child = spawn(pm2Bin, args, {
      cwd: ROOT,
      shell: IS_WIN,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { out += d })
    let settled = false
    const finish = (status) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ ok: status === 0, status, out: out.trim() })
    }
    const timer = setTimeout(() => {
      if (IS_WIN) {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true })
      } else {
        try { process.kill(-child.pid) } catch { child.kill() }
      }
      finish(-1)
    }, timeout)
    child.on('error', () => finish(-1))
    child.on('close', (code) => finish(code ?? -1))
  })

/** 仅探测 pm2 是否安装，不启动 daemon */
const hasPm2 = () => pm2Bin !== 'pm2'
const pm2HasApp = async () => {
  if (!hasPm2()) return false
  const r = await runPm2(['jlist'], 15000)
  return r.ok && r.out.includes(`"name":"${PM2_NAME}"`)
}

const header = () => {
  console.log('')
  console.log('  ============================================================')
  console.log('     Chat-DeepSeek  自动更新 / 下载 / 构建')
  console.log('  ============================================================')
  console.log('')
}

const checkNode = () => {
  const r = run('node', ['-v'])
  if (!r.ok) {
    fail('未检测到 Node.js，请先安装 22.12+')
    return false
  }
  const major = Number((r.out.match(/v(\d+)/) || [])[1] || 0)
  if (major < 22) {
    fail(`Node.js 版本过低 (${r.out})，需要 22.12+`)
    return false
  }
  info(`Node.js ${r.out}`)
  return true
}

const ensurePnpm = () => {
  if (run('pnpm', ['-v']).ok) return 'pnpm'
  info('未检测到 pnpm，尝试通过 corepack 启用...')
  if (run('corepack', ['enable']).ok && run('pnpm', ['-v']).ok) return 'pnpm'
  info('尝试安装 pnpm...')
  if (run('npm', ['install', '-g', 'pnpm']).ok && run('pnpm', ['-v']).ok) return 'pnpm'
  warn('pnpm 不可用，回退使用 npm')
  return 'npm'
}

/** 克隆或安全更新代码：完整历史、不 reset --hard、不覆盖本地改动与 server/data/ */
const syncCode = () => {
  if (!run('git', ['--version']).ok) {
    fail('未检测到 git，请先安装 Git')
    return false
  }
  if (!existsSync(join(ROOT, '.git'))) {
    const entries = readdirSync(ROOT).filter(
      (f) => !f.startsWith('.') && f !== 'server' && f !== 'node_modules'
    )
    if (entries.length > 0) {
      fail('当前目录非空且不是 git 仓库，为防覆盖已有文件已中止')
      return false
    }
    info('克隆仓库（完整历史，避免后续 push 缺少对象）...')
    if (run('git', ['clone', '--branch', 'main', REPO, '.']).ok) return true
    warn('直连失败，尝试 gh-proxy 加速代理...')
    if (run('git', ['clone', '--branch', 'main', PROXY_REPO, '.']).ok) return true
    fail('克隆失败，请检查网络或代理')
    return false
  }

  run('git', ['config', 'core.filemode', 'false'])
  info('检查远端更新...')
  let fetched = run('git', ['fetch', 'origin', 'main'])
  if (!fetched.ok) {
    warn('直连失败，尝试 gh-proxy 加速代理...')
    fetched = run('git', ['fetch', PROXY_REPO, 'main'])
  }
  if (!fetched.ok) {
    warn('获取更新失败，继续使用本地代码')
    return true
  }

  // 备份并还原本地 tracked 改动，避免脏工作区导致更新被跳过（server/data/ 与 .env 不在此列）
  const raw = spawnSync('git', ['status', '--porcelain', '-uno'], { cwd: ROOT, encoding: 'utf8' })
  if (raw.status === 0 && raw.stdout.trim()) {
    if (process.env.AUTO_UPDATE_KEEP_LOCAL === '1') {
      warn('检测到本地未提交改动，按 AUTO_UPDATE_KEEP_LOCAL=1 跳过代码覆盖')
      return true
    }
    // 不能直接 trim stdout：首行前导空格丢失会让 slice(3) 截断文件名
    const files = raw.stdout.split(/\r?\n/)
      .map((l) => l.slice(3).trim().replace(/^"|"$/g, ''))
      .filter((f) => f && existsSync(join(ROOT, f)))
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupDir = join(DATA_DIR, `local-backup-${stamp}`)
    let backed = 0
    for (const rel of files) {
      const dst = join(backupDir, rel)
      mkdirSync(dirname(dst), { recursive: true })
      try { copyFileSync(join(ROOT, rel), dst); backed += 1 } catch {}
    }
    info(`检测到 ${files.length} 个本地改动，已备份 ${backed} 个到 ${backupDir}`)
    const restore = run('git', ['checkout', '--', ...files])
    if (!restore.ok) {
      warn(`还原本地改动失败，已中止更新: ${restore.out.slice(0, 300)}`)
      return true
    }
    ok('已还原 tracked 文件，继续更新（server/data/ 与 .env 未受影响）')
  }

  const before = run('git', ['rev-parse', '--short', 'HEAD']).out
  const merge = run('git', ['merge', '--ff-only', 'origin/main'])
  if (merge.ok) {
    const after = run('git', ['rev-parse', '--short', 'HEAD']).out
    if (before === after) info(`已是最新版本 (${after})`)
    else ok(`代码已更新 (${before} → ${after})`)
  } else {
    warn('无法快进合并，保留当前代码未改动')
  }
  return true
}

const installDeps = (pm) => {
  info('检查 / 安装依赖...')
  let r = run(pm, pm === 'pnpm' ? ['install', '--frozen-lockfile'] : ['install'])
  if (!r.ok) {
    warn('默认源失败，尝试 npmmirror 镜像...')
    r = run(pm, pm === 'pnpm'
      ? ['install', '--frozen-lockfile', '--registry=https://registry.npmmirror.com']
      : ['install', '--registry=https://registry.npmmirror.com'])
  }
  if (!r.ok) {
    fail(`依赖安装失败: ${r.out.slice(-300)}`)
    return false
  }
  ok('依赖就绪')
  return true
}

const build = (pm) => {
  info('构建前端产物...')
  // 由 Node spawn 注入 NODE_ENV，避免 Windows cmd 不支持 POSIX 内联赋值
  const r = run(pm, ['build'], { env: { NODE_ENV: 'production' } })
  if (!r.ok) {
    fail(`构建失败: ${r.out.slice(-400)}`)
    return false
  }
  ok('构建完成 (dist/)')
  return true
}

const readPid = () => {
  try {
    const pid = Number(readFileSync(PID_FILE, 'utf8').trim())
    return Number.isInteger(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

const isAlive = (pid) => {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch { return false }
}

const waitPortFree = (tries = 25) =>
  new Promise((resolve) => {
    const check = (left) => {
      const sock = netConnect(PORT, '127.0.0.1')
      sock.once('connect', () => {
        sock.destroy()
        if (left <= 0) resolve(false)
        else setTimeout(() => check(left - 1), 200)
      })
      sock.once('error', () => resolve(true))
    }
    check(tries)
  })

const waitHealth = (tries = 30) =>
  new Promise((resolve) => {
    const check = (left) => {
      const req = httpGet({ host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 1000 }, (res) => {
        res.resume()
        resolve(res.statusCode === 200)
      })
      req.on('error', () => {
        if (left <= 0) resolve(false)
        else setTimeout(() => check(left - 1), 200)
      })
      req.on('timeout', () => req.destroy())
    }
    check(tries)
  })

const stopServer = async () => {
  let stopped = false
  if (await pm2HasApp()) {
    info('停止 PM2 托管进程...')
    await runPm2(['delete', PM2_NAME])
    stopped = true
  }
  const pid = readPid()
  if (pid && isAlive(pid)) {
    info(`停止旧服务 (PID ${pid})...`)
    if (IS_WIN) run('taskkill', ['/PID', String(pid), '/T', '/F'])
    else { try { process.kill(pid, 'SIGTERM') } catch {} }
    stopped = true
  }
  try { unlinkSync(PID_FILE) } catch {}
  if (stopped && !await waitPortFree()) {
    warn(`端口 ${PORT} 仍被外部进程占用，启动可能失败`)
  }
  return stopped
}

const startServer = async () => {
  mkdirSync(DATA_DIR, { recursive: true })
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    fail('未找到 dist/index.html，请先构建')
    return false
  }

  if (hasPm2()) {
    info('通过 PM2 启动服务...')
    const r = await runPm2(['start', 'ecosystem.config.cjs', '--update-env'], 12000)
    await runPm2(['save'], 8000)
    // 以 /api/health 为最终判据：部分 Windows 环境 pm2 CLI 因 wmic 等辅助进程被拦截
    // 会返回非零码，但应用本身已正常启动
    if (!await waitHealth()) {
      fail(`PM2 启动后健康检查失败: ${r.out.slice(-300)}`)
      return false
    }
    ok(`服务运行正常 → http://localhost:${PORT}`)
    return true
  } else {
    appendFileSync(LOG_FILE, `\n--- ${new Date().toISOString()} ---\n`)
    const child = spawn(process.execPath, [join(ROOT, 'server', 'index.mjs')], {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const out = (chunk) => { try { appendFileSync(LOG_FILE, chunk) } catch {} }
    child.stdout.on('data', out)
    child.stderr.on('data', out)
    child.unref()
    writeFileSync(PID_FILE, String(child.pid))
  }

  if (!await waitHealth()) {
    fail(`健康检查失败 (http://localhost:${PORT}/api/health)`)
    return false
  }
  ok(`服务运行正常 → http://localhost:${PORT}`)
  return true
}

/** 注册 PM2 开机自启（Linux 输出需以 root 执行的命令；Windows 直接使用 pm2 startup） */
const registerPm2 = async () => {
  header()
  if (!hasPm2()) {
    info('未检测到 pm2，正在安装...')
    if (!run('npm', ['install', '-g', 'pm2']).ok) {
      fail('pm2 安装失败')
      return false
    }
  }
  await stopServer()
  if (!await startServer()) return false
  info('配置 PM2 开机自启...')
  const startup = await runPm2(['startup'])
  if (startup.ok) {
    for (const line of startup.out.split('\n')) {
      if (line.includes('sudo') || line.includes('env PATH')) info(line.trim())
    }
    await runPm2(['save'])
    ok('PM2 进程已保存；若有 sudo 命令提示，在服务器执行一次即可开机自启')
  } else {
    warn('pm2 startup 未自动完成，可手动执行: pm2 startup && pm2 save')
  }
  return true
}

const status = async () => {
  const pid = readPid()
  const healthy = await waitHealth(3)
  const pm2Mode = await pm2HasApp()
  info(`运行方式: ${pm2Mode ? 'PM2' : healthy ? '后台进程（或 PM2 CLI 受限）' : '未启动'}`)
  info(`服务状态: ${healthy ? `运行中${pid ? ` (PID ${pid})` : ''}` : '未运行'}`)
  info(`数据目录: ${DATA_DIR}（已保护，更新不覆盖）`)
  info(`日志: ${LOG_FILE}`)
  const ver = run('git', ['rev-parse', '--short', 'HEAD'])
  if (ver.ok) info(`当前版本: ${ver.out}`)
  return healthy
}

/** 一键流程：更新 → 下载依赖 → 构建 → 重启服务（数据目录全程不覆盖） */
const installAll = async () => {
  header()
  info(`数据目录受保护，更新不覆盖: ${DATA_DIR}`)
  if (!checkNode()) return false
  const pm = ensurePnpm()
  if (!syncCode()) return false
  if (!installDeps(pm)) return false
  if (!build(pm)) return false
  await stopServer()
  if (!await startServer()) return false
  console.log('')
  ok(`全部完成！访问 http://localhost:${PORT}`)
  console.log(`  日志: ${LOG_FILE}`)
  console.log('  停止服务: node scripts/auto.mjs stop')
  console.log('')
  return true
}

const cmd = process.argv[2] || 'install'
let success = true
const main = async () => {
  switch (cmd) {
    case 'install':
    case 'update':
    case 'auto':
      success = await installAll(); break
    case 'start':
      header(); success = await startServer(); break
    case 'stop':
      header(); await stopServer(); ok('已停止'); break
    case 'restart':
      header(); await stopServer(); success = await startServer(); break
    case 'pm2':
    case 'pm2-register':
      success = await registerPm2(); break
    case 'status':
      header(); success = await status(); break
    default:
      fail(`未知命令: ${cmd}（可选: install / update / start / stop / restart / pm2 / status）`)
      success = false
  }
  process.exit(success ? 0 : 1)
}
await main()
