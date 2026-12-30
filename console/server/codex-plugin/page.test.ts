import { join } from 'node:path'
import { setAmbientLanguage } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { tempDir, writeText } from '../testing.ts'
import { workbenchPage, workbenchPageMeta } from './page.ts'

describe('Codex 里的 DFS 页面', () => {
  it('脚本和样式都写在页面里，脚本里的结束标签不会截断页面，重新构建后换新', () => {
    const tmp = tempDir('codex-page')
    const dir = join(tmp.dir, 'codex')
    writeText(join(dir, 'page.js'), 'const a = "</script><b>"')
    writeText(join(dir, 'page.css'), 'body{margin:1px}')
    const page = workbenchPage('https://desk.example.ts.net', dir)
    expect(page).toContain('body{margin:1px}')
    expect(page).toContain('const a = "<\\/script><b>"')
    expect(page).toContain('"frameOrigin":"https://desk.example.ts.net"')
    expect(page).not.toMatch(/(src|href)="(?!data:)/)
    writeText(join(dir, 'page.css'), 'body{margin:22px}')
    expect(workbenchPage(null, dir)).toContain('body{margin:22px}')
    tmp.remove()
  })

  it('没有构建时写明怎么办', () => {
    setAmbientLanguage('zh')
    expect(workbenchPage(null, '/nonexistent')).toContain('运行 pnpm build')
  })

  it('没有 HTTPS 地址时不要网络权限，也不放行任何外部页面', () => {
    const custom = 'https://desk.example.ts.net:9012'
    expect(workbenchPageMeta(custom).ui.csp.frameDomains).toEqual([custom])
    expect(workbenchPageMeta(null).ui.csp).toEqual({ frameDomains: [], resourceDomains: ['blob:'] })
    expect(workbenchPageMeta(null)['openai/ui']).toEqual({ availableDisplayModes: ['fullscreen'] })
    expect(workbenchPageMeta('https://desk.example.ts.net').ui.csp.frameDomains).toEqual([
      'https://desk.example.ts.net',
    ])
  })
})
