import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { acceptLanguageOf, type Language } from '@dfs/contracts'
import { type RecoveryInfo, recoveryPage } from '../gate-page.ts'
import type { ServerLayout } from './layout.ts'
import { RECOVERY_HEADER } from './recovery-tag.ts'
import type { SwitchRecord } from './switch-record.ts'

export function recoveryInfo(record: SwitchRecord, layout: ServerLayout): RecoveryInfo {
  const verdict = record.verdict
  const names = verdict ? [...verdict.newer, ...verdict.missing, ...verdict.unreadable] : []
  return {
    from: record.from,
    to: record.to,
    reason: record.reason,
    databases: [...new Set(names)].map((name) => join(layout.dataDir, name)),
    backup: record.backup,
    logs: [layout.logFile, join(layout.dataDir, 'logs', 'console.log')],
    unit: layout.unit,
  }
}

export function serveRecovery(options: {
  tag: string
  port: number
  info: RecoveryInfo
  language: (acceptLanguage: string | undefined) => Language
}): Promise<Server> {
  const pages = new Map<Language, string>()
  const pageFor = (language: Language) => {
    let html = pages.get(language)
    if (!html) {
      html = recoveryPage(language, options.info)
      pages.set(language, html)
    }
    return html
  }
  const server = createServer((req, res) => {
    req.resume()
    const accept = typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : undefined
    const body = pageFor(options.language(accept))
    res.writeHead(503, {
      [RECOVERY_HEADER]: options.tag,
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, '127.0.0.1', () => resolve(server))
  })
}

export const recoveryLanguage = (accept: string | undefined) => acceptLanguageOf(accept)
