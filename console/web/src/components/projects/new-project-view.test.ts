import { createElement, type MouseEvent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { NewProjectView, ProjectsDirProblem } from './new-project-view'

interface LinkProps {
  to: string
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
}

const links = vi.hoisted(() => [] as LinkProps[])
vi.mock('@/lib/router', async (load) => ({
  ...(await load<typeof import('@/lib/router')>()),
  Link: (props: LinkProps) => {
    links.push(props)
    return null
  },
}))

beforeEach(() => {
  links.length = 0
})

const show = (inSettings: boolean, onLeave = vi.fn()) => {
  renderToStaticMarkup(createElement(ProjectsDirProblem, { problem: 'Folder not found', inSettings, onLeave }))
  return onLeave
}
const click = (keys: Partial<MouseEvent<HTMLAnchorElement>> = {}) =>
  links[0]?.onClick?.({ button: 0, ...keys } as MouseEvent<HTMLAnchorElement>)

it('新建项目里点"前往设置"到存储，同时收起弹框', () => {
  const onLeave = show(true)
  expect(links.map((link) => link.to)).toEqual(['/settings/storage'])
  click()
  expect(onLeave).toHaveBeenCalledTimes(1)
})

it('在新标签页打开设置时弹框不动', () => {
  const onLeave = show(true)
  for (const keys of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) click(keys)
  expect(onLeave).not.toHaveBeenCalled()
})

it('不在设置里改的问题不给链接', () => {
  show(false)
  expect(links).toEqual([])
})

it('新建表单只输入短名和可选标题，保留引擎选择', () => {
  const html = renderToStaticMarkup(
    createElement(NewProjectView, {
      home: '/home/me',
      busy: { current: false },
      onBack: vi.fn(),
      onClose: vi.fn(),
      onCreated: vi.fn(),
    }),
  )
  expect(html.match(/data-slot="input"/g)).toHaveLength(2)
  expect(html).toContain('placeholder="ai_meeting"')
  expect(html).toContain('data-engine-option="hyperframes"')
})
