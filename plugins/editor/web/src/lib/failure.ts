import { ambientLanguage, copyOf } from '@dfs/contracts'
import { failureCopy } from '../copy/lib/failure'

const NETWORK = /failed to fetch|networkerror|load failed|network request failed|err_connection/i
const BARE_STATUS = /^(\d{3})\b[^\u3400-\u9fff]*$/
const CHINESE = /[\u3400-\u9fff]/

export interface Failure {
  text: string
  detail: string | null
}

export const OFFLINE_TEXT = (): string => copyOf(failureCopy).unreachable
export const UNREACHABLE_TITLE = (): string => copyOf(failureCopy).unreachableShort
export const UNREACHABLE_TEXT = (): string => copyOf(failureCopy).unreachableHint

export function cannotOpenText(message: string) {
  return copyOf(failureCopy).fixRetry(message)
}

export function rawErrorOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export function failureOf(error: unknown): Failure {
  const raw = rawErrorOf(error).trim()
  if (NETWORK.test(raw)) return { text: OFFLINE_TEXT(), detail: raw }
  const status = BARE_STATUS.exec(raw)
  if (status) return { text: copyOf(failureCopy).serverError(status[1]), detail: raw }
  if (ambientLanguage() !== 'en' && !CHINESE.test(raw))
    return { text: copyOf(failureCopy).unexpected, detail: raw || String(error) || null }
  return { text: raw, detail: null }
}

export function errorText(error: unknown) {
  const raw = rawErrorOf(error).trim()
  if (NETWORK.test(raw)) return OFFLINE_TEXT()
  const status = BARE_STATUS.exec(raw)
  return status ? copyOf(failureCopy).serverError(status[1]) : raw
}

export function playFailureText(error: unknown) {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError') return copyOf(failureCopy).blocked
  if (name === 'NotSupportedError') return copyOf(failureCopy).cantPlay
  return copyOf(failureCopy).cantPlayWhy(errorText(error))
}
