import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { ProviderStatus } from '../../../../shared/api'
import { AgentStatus } from './agent-controls'

it('已登录的助手提示问题时仍能核对套餐，邮箱默认隐藏，停用后不再显示账号', () => {
  const email = 'studio@example.test'
  const status = {
    id: 'codex',
    enabled: true,
    installed: true,
    loggedIn: true,
    account: { email, plan: 'Pro' },
    problem: '连接超时',
  } as ProviderStatus
  const render = (enabled: boolean) => renderToStaticMarkup(createElement(AgentStatus, { status, enabled }))
  const active = render(true)
  expect(active).toContain(status.problem)
  expect(active).toContain('Pro')
  expect(active).toContain('aria-pressed="false"')
  expect(active).not.toContain(email)
  const disabled = render(false)
  expect(disabled).not.toContain('aria-pressed')
  expect(disabled).not.toContain('Pro')
})
