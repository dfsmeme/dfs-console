import { AGENT_LANGUAGE_HEADER, copyOf } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { agentLanguageMiddleware, requestAgentLanguage, withAgentLanguage } from './agent-language.ts'

const table = { zh: '中', en: 'en' }

describe('给助手的语言', () => {
  it('对话的请求里，copyOf 跟着对话的语言；请求外照主机的语言', () => {
    expect(withAgentLanguage('en', () => copyOf(table))).toBe('en')
    expect(copyOf(table)).toBe('中')
  })

  it('请求头带了语言就照它，没带照主机的语言', async () => {
    const seen: string[] = []
    const context = (value?: string) => ({
      req: { header: (name: string) => (name === AGENT_LANGUAGE_HEADER ? value : undefined) },
    })
    await agentLanguageMiddleware(context('en'), async () => {
      seen.push(copyOf(table))
    })
    await agentLanguageMiddleware(context(), async () => {
      seen.push(copyOf(table))
    })
    expect(seen).toEqual(['en', '中'])
    expect(requestAgentLanguage(new Headers({ [AGENT_LANGUAGE_HEADER]: 'en' }))).toBe('en')
  })
})
