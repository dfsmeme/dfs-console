import { ambientLanguage, colon, copyOf, semicolon } from '@dfs/contracts'
import { failureCopy } from '../copy/lib/failure'
import { pluginNames } from './plugin-page'

const HAN = /\p{Script=Han}/u
const CLAUSE_END = /[\uff01\uff1f\uff1b\uff0c\u3001]$/u
const TRAILING_STOP = /[\u3002.]+$/u

export const UNREACHABLE = (): string => copyOf(failureCopy).unreachable(pluginNames().title)
export const HOST_SILENT = (): string => copyOf(failureCopy).hostSilent
export const RETRY_LATER = (): string => copyOf(failureCopy).retryLater

export interface Failure {
  reason: string
  detail: string | null
}

export function failureOf(message: string, fallback: string): Failure {
  const text = message.trim()
  if (!text) return { reason: fallback, detail: null }
  const english = ambientLanguage() === 'en'
  if (!english && !HAN.test(text)) return { reason: fallback, detail: text }
  if (english) return { reason: text, detail: null }
  const at = text.indexOf(colon())
  if (at > 0) {
    const rest = text.slice(at + colon().length).trim()
    if (rest && !HAN.test(rest)) return { reason: text.slice(0, at).trim(), detail: rest }
  }
  return { reason: text, detail: null }
}

export function errorFailure(error: unknown, fallback: string) {
  return failureOf(error instanceof Error ? error.message : String(error ?? ''), fallback)
}

export function withNext(reason: string, next: string) {
  const head = reason.replace(TRAILING_STOP, '')
  if (ambientLanguage() === 'en') return `${head}. ${next}`
  return CLAUSE_END.test(head) ? `${head}${next}` : `${head}${semicolon()}${next}`
}

export function replyMessage(status: number, body: string) {
  const text = body.trim()
  let error: unknown = null
  try {
    error = (JSON.parse(text) as { error?: unknown }).error
  } catch {}
  if (typeof error === 'string' && error) return error
  if (!text) return copyOf(failureCopy).returned(pluginNames().title, status)
  return HAN.test(text) ? text : copyOf(failureCopy).returnedText(pluginNames().title, status, text)
}
