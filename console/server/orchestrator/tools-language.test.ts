import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it } from 'vitest'
import { prepareTool, reviewTool, statusTool } from '../climbs/mcp.ts'
import { DELEGATE_TASK, toolsFor } from './mcp.ts'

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

function tools(language: 'zh' | 'en'): Tool[] {
  return [...toolsFor(true, language), prepareTool([], language), statusTool(language), reviewTool(language)]
}

describe('工作台给助手的工具（编排、爬坡）两种语言', () => {
  it('名字、参数、必填、取值一样，只有说明不同', () => {
    expect(skeleton(tools('en'))).toEqual(skeleton(tools('zh')))
    expect(texts(tools('en'))).not.toEqual(texts(tools('zh')))
  })

  it('英文的说明里没有中文', () => {
    expect(texts(tools('en')).filter((text) => HAN.test(text))).toEqual([])
  })

  it('同一种语言每次给的工具列表逐字节一样', () => {
    expect(JSON.stringify(tools('en'))).toBe(JSON.stringify(tools('en')))
  })
})

it('同语言复用编排工具和顺序，委托写清上下文、权限、收尾和原会话续办', () => {
  for (const language of ['zh', 'en'] as const) {
    const tools = toolsFor(true, language)
    expect(toolsFor(true, language)).toBe(tools)
    expect(toolsFor(false, language)).toEqual(tools.filter((tool) => tool.name !== DELEGATE_TASK))
    const delegate = JSON.stringify(tools.find((tool) => tool.name === DELEGATE_TASK))
    expect(delegate).toMatch(/父对话历史|parent history/)
    expect(delegate).toMatch(/只读.*权限控制|read-only.*permissions/)
    expect(delegate).toMatch(/共享插件数据|share plugin data/)
    expect(delegate).toMatch(/统一合写、出片|integration and rendering/)
    expect(tools.find((tool) => tool.name === 'task_status')?.description).toMatch(
      /thread_answer.*thread_send.*threadId/,
    )
  }
})
