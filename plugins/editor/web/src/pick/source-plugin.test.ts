import { describe, expect, it } from 'vitest'
import { isProjectImporter, JSX_DEV_RUNTIME, sourceLocationsForProjectCode } from './source-plugin'

const editorDir = '/repo/plugins/editor/'
const runtime = '/repo/plugins/editor/web/src/pick/jsx-dev-runtime.ts'

function resolve(source: string, importer: string | undefined) {
  const plugin = sourceLocationsForProjectCode(editorDir, runtime)
  const hook = plugin.resolveId as (source: string, importer: string | undefined) => string | null
  return hook(source, importer)
}

describe('只给工程代码换 jsx-dev-runtime', () => {
  it('工程里的文件换成记位置的那一份', () => {
    expect(resolve(JSX_DEV_RUNTIME, '/work/video/remotion/src/hook.tsx')).toBe(runtime)
    expect(resolve(JSX_DEV_RUNTIME, '/work/video/remotion/src/hook.tsx?t=123')).toBe(runtime)
  })

  it('剪辑插件自己的、node_modules 里的、虚拟模块不换', () => {
    expect(resolve(JSX_DEV_RUNTIME, '/repo/plugins/editor/web/src/editor/preview.tsx')).toBeNull()
    expect(resolve(JSX_DEV_RUNTIME, '/work/video/remotion/node_modules/@remotion/x/dist/a.js')).toBeNull()
    expect(resolve(JSX_DEV_RUNTIME, '\0virtual')).toBeNull()
    expect(resolve(JSX_DEV_RUNTIME, undefined)).toBeNull()
  })

  it('别的模块不管', () => {
    expect(resolve('react/jsx-runtime', '/work/video/remotion/src/hook.tsx')).toBeNull()
    expect(resolve('remotion', '/work/video/remotion/src/hook.tsx')).toBeNull()
    expect(isProjectImporter('/work/video/a.tsx', editorDir)).toBe(true)
  })
})
