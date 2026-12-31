// 中文输出脚本：bat 保持纯 ASCII（连参数都是 ASCII key），中文由此处以 UTF-8 输出
// 用法: node scripts/deploy-ui.mjs <action> [args...]
const [action, ...args] = process.argv.slice(2)

const TEXT = {
  stepEnv: '检查运行环境',
  stepInstall: '安装项目依赖',
  stepType: '类型检查',
  stepBuild: '构建静态站点',
  stepZip: '打包分发 zip',
  pnpmInstalling: '未检测到 pnpm，正在安装...',
  envOk: (v, p) => `Node.js ${v} / pnpm ${p}`,
  depsOk: '依赖就绪',
  typeOk: 'TypeScript 类型检查通过',
  typeWarn: '类型检查未通过，仍继续构建',
  buildOk: '构建完成',
  zipWarn: 'zip 打包失败，但 dist 目录已可直接使用',
  errNode: '未检测到 Node.js，请先安装 22.12 或更高版本',
  errPnpm: 'pnpm 安装失败，请手动执行 npm install -g pnpm',
  errDeps: '依赖安装失败，请检查网络后重试',
  errBuild: '构建失败',
}

const out = []
switch (action) {
  case 'header':
    out.push(
      '',
      '  ============================================================',
      '     Chat-DeepSeek  一键部署',
      '     从源码到可用成品，自动完成全部步骤',
      '  ============================================================',
      ''
    )
    break
  case 'step': {
    const [n, total, key] = args
    out.push('', `  [${n}/${total}] ${TEXT[key] || key}`)
    break
  }
  case 'info':
    out.push(`       - ${TEXT[args[0]] || args[0]}`)
    break
  case 'ok':
  case 'warn':
  case 'fail': {
    const [key, sec, a1, a2] = args
    let label
    if (key === 'envOk') label = TEXT.envOk(a1, a2)
    else if (key === 'zipMade') label = `已生成 ${sec}`
    else label = TEXT[key] || key
    const shownSec = key === 'zipMade' ? undefined : sec
    const mark = action === 'ok' ? '[OK]' : action === 'warn' ? '[!]' : '[X]'
    out.push(`       ${mark} ${label}${shownSec !== undefined ? `  (${shownSec}s)` : ''}`)
    break
  }
  case 'summary': {
    const [step, total, dir, zip] = args
    out.push(
      '',
      '  ------------------------------------------------------------',
      '    部署汇总',
      '  ------------------------------------------------------------',
      `     完成步骤: ${step} / ${total}`,
      `     构建产物: ${dir}\\dist`
    )
    if (zip) out.push(`     分发文件: ${dir}\\${zip}`)
    out.push(
      '',
      '     本地启动（含后端网关，默认 http://localhost:3000）:',
      '       方式一: node server/index.mjs  然后打开 http://localhost:3000',
      '       方式二: 下方输入 y 直接启动（启动后按 Ctrl+C 停止）',
      '       方式三: 双击 start.bat（Windows）/ bash start.sh（Mac/Linux）',
      '',
      '     注意: 首次使用需在设置中填入自己的 API Key',
      '     发布: push 到 GitHub 后由 Auto Release 自动发版，可在 Releases 页查看状态',
      '  ------------------------------------------------------------',
      ''
    )
    break
  }
  case 'launch':
    out.push('  是否现在启动本地服务并打开浏览器？[y/N]: ')
    break
  case 'launched':
    out.push('  已启动 http://localhost:3000 —— 按 Ctrl+C 停止服务', '')
    break
  case 'startHeader':
    out.push(
      '',
      '  ============================================================',
      '     Chat-DeepSeek  本地启动',
      '     服务地址: http://localhost:3000（含后端网关）',
      '     浏览器将自动打开；按 Ctrl+C 停止服务',
      '  ============================================================',
      ''
    )
    break
  case 'startNoBuild':
    out.push('', '  [X] 未找到构建产物 dist/index.html', '      请先双击 deploy.bat 完成构建，再运行本脚本', '')
    break
}
console.log(out.join('\n'))
