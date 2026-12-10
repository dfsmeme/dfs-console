import { AsyncLocalStorage } from 'node:async_hooks'
import {
  AGENT_LANGUAGE_HEADER,
  agentLanguageOf,
  type Bilingual,
  type Language,
  setLanguageScope,
  textLanguage,
} from '@dfs/contracts'

const current = new AsyncLocalStorage<Language>()

setLanguageScope(() => current.getStore())

export function withAgentLanguage<T>(language: Language, run: () => T): T {
  return current.run(language, run)
}

export function agentLanguage(): Language {
  return textLanguage()
}

export function agentCopy<T>(table: Bilingual<T>): T {
  return table[agentLanguage()]
}

export function requestAgentLanguage(header: { get(name: string): string | null | undefined } | null | undefined) {
  return agentLanguageOf(header?.get(AGENT_LANGUAGE_HEADER))
}

export function agentLanguageMiddleware(
  c: { req: { header(name: string): string | undefined } },
  next: () => Promise<void>,
): Promise<void> {
  const header = c.req.header(AGENT_LANGUAGE_HEADER)
  if (!header) return next()
  return withAgentLanguage(agentLanguageOf(header), next)
}
