import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { zipSync } from 'fflate'

const out = process.argv[2]
if (!out) {
  console.error('Usage: node scripts/package.mjs <output.zip>')
  process.exit(1)
}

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
console.log(`[OK] 已生成 ${out} (${Object.keys(files).length} 文件, ${(zipped.length / 1024 / 1024).toFixed(2)} MB)`)
