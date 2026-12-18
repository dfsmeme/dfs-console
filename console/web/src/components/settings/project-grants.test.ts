import { ambientLanguage, setAmbientLanguage } from '@dfs/contracts'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import type { RemoteAuditEntry } from '../../../../shared/api'
import { remoteSettingsCopy } from '../../copy/components/settings/remote-settings'
import { ProjectAuditRows } from './project-grants'

const initial = ambientLanguage()
afterEach(() => setAmbientLanguage(initial))

function render(kind: string, ok: boolean, detail: string | null) {
  const entry: RemoteAuditEntry = {
    id: 1,
    at: 0,
    initiatorId: 'a',
    initiatorName: 'A',
    peerId: 'a',
    peerName: 'A',
    projectId: 'p',
    generation: 1,
    session: null,
    target: 'api/upload-batches/b1/items/upl_1',
    kind,
    ok,
    detail,
  }
  return renderToStaticMarkup(createElement(ProjectAuditRows, { entries: [entry] }))
}

it.each([
  ['zh', '请求已处理', '已取消上传', '未取消任何上传'],
  ['en', 'Request processed', 'Upload cancelled', 'No uploads cancelled'],
] as const)('上传请求的处理状态和实际取消结果分开显示（%s）', (language, processed, cancelled, unchanged) => {
  setAmbientLanguage(language)
  const copy = remoteSettingsCopy[language]
  for (const kind of ['assets.upload', 'assets.direct']) {
    for (const detail of [cancelled, unchanged, null]) {
      const html = render(kind, true, detail)
      expect(html).toContain(processed)
      expect(html).not.toContain(copy.auditOk)
      expect(html.includes(cancelled)).toBe(detail === cancelled)
      expect(html.includes(unchanged)).toBe(detail === unchanged)
    }
    const failure = render(kind, false, 'missing')
    expect(failure).toContain(copy.auditFailed)
    expect(failure).toContain('missing')
  }
  expect(render('files.read', true, null)).toContain(copy.auditOk)
})
