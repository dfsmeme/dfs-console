import { describe, expect, it } from 'vitest'
import { builtPluginPage } from './plugin-page.ts'

const base = '/projects/p/plugins/editor/h/'
const url = (path: string) =>
  new Request(new URL(path, `http://localhost${base}`), { headers: { Accept: 'text/html' } })

describe('工作台的插件页面', () => {
  it('深层页面和构建资源使用同一个项目的挂载前缀', async () => {
    const read = async (file: string) => new TextEncoder().encode(file === 'index.html' ? '<head></head>' : file)
    const serve = builtPluginPage(base, 'editor', read)
    const page = await serve(url('工程/renders?theme=dark'))
    expect(await page.text()).toContain(`<base href="${base}">`)
    expect(page.headers.get('cache-control')).toBe('no-store')
    const asset = await serve(url('assets/preview-a12b.js'))
    expect(await asset.text()).toBe('assets/preview-a12b.js')
    expect(asset.headers.get('cache-control')).toContain('immutable')
    expect((await serve(url('../assets/preview-a12b.js'))).status).toBe(404)
  })

  it('缺少构建时给出命令，重新打开时读取新产物', async () => {
    let built = false
    const serve = builtPluginPage(base, 'editor', async () => {
      if (!built) throw Object.assign(new Error(), { code: 'ENOENT' })
      return new TextEncoder().encode('<head></head>')
    })
    const missing = await serve(url(''))
    expect(missing.status).toBe(503)
    expect(await missing.text()).toContain('pnpm --filter @dfs/editor build')
    built = true
    expect((await serve(url(''))).status).toBe(200)
  })
})
