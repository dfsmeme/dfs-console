import { describe, expect, it } from 'vitest'
import type { EnginesState } from '../../../shared/api'
import { currentEngine, engineLabel, entryUrl, isUiBase, uiRouteOf } from './engines'

const state: EnginesState = {
  base: '/projects/p/plugins/editor/',
  problem: null,
  canChoose: true,
  revision: 'v1',
  project: { engine: 'hyperframes', dir: 'video', path: 'h/video/' },
}

describe('项目的工程', () => {
  it('从地址认是不是项目的工程', () => {
    expect(currentEngine(state, '/projects/p/plugins/editor/h/video/')?.engine).toBe('hyperframes')
    expect(currentEngine(state, '/projects/p/plugins/editor/r/gone/')).toBeNull()
    expect(currentEngine({ ...state, project: null }, '/projects/p/plugins/editor/h/video/')).toBeNull()
    expect(currentEngine(null, '/')).toBeNull()
  })

  it('界面的前缀和页面', () => {
    expect(isUiBase('/projects/p/plugins/editor/h/')).toBe(true)
    expect(isUiBase('/projects/p/plugins/editor/r/h/')).toBe(false)
    expect(isUiBase('/h/')).toBe(true)
    expect(uiRouteOf('/b/h/film/', '/b/h/')).toEqual({ slug: 'film', page: '' })
    expect(uiRouteOf('/b/h/=/renders', '/b/h/')).toEqual({ slug: null, page: 'renders' })
  })

  it('重新打开时留着归属和主题，别的参数不带', () => {
    expect(entryUrl(state, '?owner=t&c=Main&theme=dark')).toBe('/projects/p/plugins/editor/?owner=t&theme=dark')
    expect(engineLabel({ engine: 'remotion', dir: '.' })).toEqual({ dir: '根目录', engine: 'Remotion' })
  })
})
