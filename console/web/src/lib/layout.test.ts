import sidebarSource from '@dfs/ui/components/ui/sidebar?raw'
import { describe, expect, it } from 'vitest'
import indexCss from '../index.css?raw'
import { WIDE_MIN_WIDTH, WIDE_QUERY } from './layout'

describe('手机尺寸跟着布局换', () => {
  it('sm 断点和换手机布局的宽度一样，不用 coss 自带的 640', () => {
    const breakpoint = indexCss.match(/--breakpoint-sm:\s*([\d.]+)rem;/)
    expect(breakpoint).not.toBeNull()
    expect(Number(breakpoint?.[1]) * 16).toBe(WIDE_MIN_WIDTH)
    expect(WIDE_QUERY).toBe('(min-width: 768px)')
  })

  it('侧栏换抽屉的宽度也一样', () => {
    expect(sidebarSource).toContain(`useMediaQuery("(max-width: ${WIDE_MIN_WIDTH - 1}px)")`)
  })
})
