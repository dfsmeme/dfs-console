import type { Language } from '@dfs/contracts'
import { withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { expect, it } from 'vitest'
import { listTools } from './mcp.ts'

const HAN = /[\u3400-\u9fff\u3000-\u303f\uff01-\uff60]/

function skeleton(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(skeleton)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'description' && key !== 'title')
      .map(([key, item]) => [key, skeleton(item)]),
  )
}

it('两种语言的工具参数一样，英文里没有中文', () => {
  const listed = (language: Language) => withAgentLanguage(language, listTools)
  expect(skeleton(listed('en'))).toEqual(skeleton(listed('zh')))
  expect(JSON.stringify(listed('en').map(({ description, inputSchema }) => [description, inputSchema]))).not.toMatch(
    HAN,
  )
  expect(JSON.stringify(listed('zh'))).toMatch(HAN)
})
