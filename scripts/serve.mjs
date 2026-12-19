import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { join, extname, resolve, sep } from 'node:path'
import { exec } from 'node:child_process'

const root = resolve('dist')
const port = Number(process.env.PORT) || 4173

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
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
    let target = resolve(join(root, urlPath))

    // 防目录穿越：目标必须在 dist 根目录内
    if (target !== root && !target.startsWith(root + sep)) {
      res.writeHead(403).end('Forbidden')
      return
    }

    let info = await stat(target).catch(() => null)
    if (info?.isDirectory()) {
      target = join(target, 'index.html')
      info = await stat(target).catch(() => null)
    }
    // SPA 回退：路径不存在时返回 index.html
    if (!info) target = join(root, 'index.html')

    const body = await readFile(target)
    res.writeHead(200, {
      'Content-Type': MIME[extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    res.end(body)
  } catch (err) {
    res.writeHead(500).end(`Server error: ${err.message}`)
  }
})

server.listen(port, () => {
  const url = `http://localhost:${port}`
  console.log(`Serving dist at ${url}`)
  if (process.env.NO_BROWSER !== '1') {
    const opener = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`
    exec(opener, () => {})
  }
})
