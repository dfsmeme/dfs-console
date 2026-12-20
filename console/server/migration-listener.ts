import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { acceptLanguageOf, MIGRATION_PATH, progressText } from '@dfs/contracts'
import { isClientUserAgent } from '@dfs/contracts/desktop'
import { PROGRESS } from '@dfs/updater/upgrade'
import { CONSOLE_SETTINGS } from '../shared/api.ts'
import { readCookie, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from './cookies.ts'
import { findDeviceBySession } from './devices.ts'
import { ConsoleListener, isLoopbackRequest } from './listener.ts'

const { home, port, host, isolated } = workerData
const db = new DatabaseSync(join(home, 'console.db'), { readOnly: true, timeout: 500 })
let direct = false
try {
  const setting = db.prepare('SELECT value FROM settings WHERE key=?').get(CONSOLE_SETTINGS.lanDirect)
  direct = !isolated && (!setting || setting.value === 'true')
} catch {}
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Connection', 'close')
  res.statusCode = 503
  try {
    if (req.method !== 'GET' || (!isLoopbackRequest(req.socket) && !isClientUserAgent(req.headers['user-agent'])))
      return res.end()
    const token = readCookie(req.headers.cookie, SESSION_COOKIE)
    if (!findDeviceBySession(db, token, Date.now() - SESSION_MAX_AGE_SECONDS * 1000)) return res.end()
    const { value } = JSON.parse(readFileSync(join(home, PROGRESS), 'utf8'))
    if (req.url === MIGRATION_PATH) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify(value))
    }
    if (!req.headers.accept?.includes('text/html')) return res.end()
    const text = progressText(value, acceptLanguageOf(req.headers['accept-language']))
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    return res.end(`<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width, initial-scale=1">${text.retry ? '' : '<meta http-equiv="refresh" content="1">'}<title>DFS Console</title>
   <style>:root{color-scheme:light dark}body{display:grid;place-items:center;height:100dvh;margin:0;font:15px system-ui}main{width:min(80vw,24rem)}progress{width:100%;accent-color:#328378}</style>
   <main><strong>${text.title}</strong><p>${text.detail}</p>${text.retry || `<progress max="${Number(value.total) || 1}" ${value.total ? `value="${Number(value.done)}"` : ''}></progress>`}</main>`)
  } catch {
    return res.end()
  }
})
await new ConsoleListener({ server, port, localHost: host }).start(direct)
parentPort?.postMessage('ready')
