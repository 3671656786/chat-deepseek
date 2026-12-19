import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync } from 'fflate'

const date = new Date()
const stamp = [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0'),
].join('')
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const out = process.argv[2] || `chat-deepseek-v${version}-${stamp}.zip`

const collect = (dir, base = '') => {
  const files = {}
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const rel = base ? `${base}/${entry}` : entry
    if (statSync(full).isDirectory()) {
      Object.assign(files, collect(full, rel))
    } else {
      files[rel] = new Uint8Array(readFileSync(full))
    }
  }
  return files
}

const files = collect('dist')
const zipped = zipSync(files, { level: 6 })
writeFileSync(out, Buffer.from(zipped))
console.log(`[OK] ${out} (${Object.keys(files).length} files, ${(zipped.length / 1024 / 1024).toFixed(2)} MB)`)
