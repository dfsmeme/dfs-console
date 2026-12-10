import { copyOf, type Language } from '@dfs/contracts'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it } from 'vitest'
import { withAgentLanguage } from './agent-language.ts'
import { checkTool } from './checks/tool.ts'
import { addAssetTool, grabTool, instructionsFor } from './mcp.ts'
import { renderToolsList } from './renders/tools.ts'

const HAN = /[㐀-鿿　-〿！-｠]/

function skeleton(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(skeleton)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'description' && key !== 'title')
      .map(([key, item]) => [key, skeleton(item)]),
  )
}

function texts(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(texts)
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, item]) =>
    (key === 'description' || key === 'title') && typeof item === 'string' ? [item] : texts(item),
  )
}

function listed(language: Language) {
  return withAgentLanguage(language, () => ({
    tools: [grabTool(1568), addAssetTool([]), ...renderToolsList(), checkTool()] as Tool[],
    instructions: instructionsFor(true, true, true, '', true),
  }))
}

describe('给助手的文字照对话的语言', () => {
  it('中英两份的工具一样：名字、参数、必填、取值都对得上，只有说明的字不同', () => {
    const zh = listed('zh')
    const en = listed('en')
    expect(skeleton(en.tools)).toEqual(skeleton(zh.tools))
    expect(texts(en.tools)).not.toEqual(texts(zh.tools))
  })

  it('英文的工具说明、参数说明和总的说明里没有中文', () => {
    const en = listed('en')
    expect(texts(en.tools).filter((text) => HAN.test(text))).toEqual([])
    expect(HAN.test(en.instructions)).toBe(false)
  })

  it('对话的请求里，copyOf 跟着对话的语言；请求外照主机的语言', () => {
    const table = { zh: '中', en: 'en' }
    expect(withAgentLanguage('en', () => copyOf(table))).toBe('en')
    expect(copyOf(table)).toBe('中')
  })
})
