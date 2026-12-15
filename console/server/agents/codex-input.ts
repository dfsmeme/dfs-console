import type { AgentFailure } from '../../shared/api.ts'
import { bareBadRequest, jsonIn } from './failure.ts'

const UNSUPPORTED = 'subscription_sharing_unsupported_capability'

export function rejectedInput(value: unknown, depth = 0): boolean {
  if (!value || depth > 6) return false
  if (typeof value === 'string') {
    if (!value.includes(UNSUPPORTED)) return false
    return rejectedInput(jsonIn(value), depth + 1)
  }
  if (typeof value !== 'object' || Array.isArray(value)) return false
  const { code, param, error, message, additionalDetails, badRequest, codexErrorInfo } = value as Fields
  if (typeof code === 'string' && code) return code === UNSUPPORTED && param === 'input'
  return [error, message, additionalDetails, badRequest, codexErrorInfo].some((nested) =>
    rejectedInput(nested, depth + 1),
  )
}

export function rejectedDetail(detail?: string | null) {
  if (!detail) return false
  const [info, ...rest] = detail.split('\n')
  return (
    rejectedInput(detail) ||
    (info.startsWith('codexErrorInfo:') && (rejectedInput(info) || rejectedInput(rest.join('\n'))))
  )
}

type Fields = Record<string, unknown>

export function genericTurnError(error?: Fields) {
  if (!error) return true
  const info = error.codexErrorInfo
  if (info && info !== 'other' && info !== 'badRequest') return false
  return (
    !error.code &&
    !error.param &&
    !error.additionalDetails &&
    !error.error &&
    (!error.message || (typeof error.message === 'string' && bareBadRequest(error.message)))
  )
}

export function inputFailure(
  failure: AgentFailure,
  session: string | null,
  evidence: Fields,
  final?: Fields,
): AgentFailure {
  if (!session) return { ...failure, codexInputSession: null }
  const detail =
    rejectedInput(final?.message) || rejectedDetail(failure.detail)
      ? failure.detail
      : [failure.detail, JSON.stringify(evidence)].filter(Boolean).join('\n')
  return { ...failure, kind: 'badRequest', retryable: false, reason: null, detail, codexInputSession: session }
}
