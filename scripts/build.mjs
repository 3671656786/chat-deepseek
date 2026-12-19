import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'

rmSync('dist', { recursive: true, force: true })

const bin = process.platform === 'win32' ? 'rspack.cmd' : 'rspack'
const result = spawnSync(bin, ['build', '-c', 'rspack.config.ts'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, NODE_ENV: 'production' },
})

process.exit(result.status ?? 1)
